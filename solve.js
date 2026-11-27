// Fast drop-in for makefun-diff 1.0.0: run({old, new}) returns the same
// patch string the reference implementation returns.
//
// How it stays identical: the edit script follows the reference rule
// exactly. Lines are cut after every "\n" (a "\r" is part of its line;
// a final fragment without "\n" is a line; two lines are equal only as
// identical code units, newline included). The longest common prefix
// of lines is kept, then the longest common suffix of what is left.
// Between them runs Myers's greedy furthest-reaching search: on each
// diagonal the candidate reaching furthest into the old text wins, a
// deletion wins a tie against an insertion, moves past either text's
// end are not candidates, no edge diagonal is pruned, and every run of
// equal lines (the snake) is followed as far as it goes. The first path
// reaching both ends is the script. Backtracking replays the same
// candidate comparison against the stored per-level furthest points, so
// the reconstructed script is the very path the forward search chose.
//
// How it is faster: each text is split once and every distinct line is
// interned to a small integer id, so every equality test in the search
// is an integer compare; the search itself keeps furthest points in
// compact Int32Arrays and allocates nothing per step.

const KEEP = 0;
const DEL = 1;
const INS = 2;
const CONTEXT = 3;

// One pass over a text: split it at every "\n" and intern each line to
// an integer id. The split parts are the lines without their "\n"; every
// line except a bare final one had a "\n", and only the final line can
// be bare, so newline lines and bare lines are interned in two maps
// sharing one id counter — a bare "a" and a newline "a\n" then never
// share an id, while identical lines across both texts always do.
function scan(text, intern) {
  const parts = text.split("\n");
  const lastPart = parts[parts.length - 1];
  const bare = lastPart !== "";
  const count = bare ? parts.length : parts.length - 1;
  const ids = new Int32Array(count);
  const nlMap = intern.nl;
  for (let i = 0; i < count; i++) {
    const part = parts[i];
    if (bare && i === count - 1) {
      let id = intern.bare.get(part);
      if (id === undefined) { id = intern.next++; intern.bare.set(part, id); }
      ids[i] = id;
    } else {
      let id = nlMap.get(part);
      if (id === undefined) { id = intern.next++; nlMap.set(part, id); }
      ids[i] = id;
    }
  }
  return { parts, count, bare, ids };
}

// Myers search over id arrays a (length n) and b (length m). Returns the
// edit script as merged runs [{kind, count}] in order.
//
// Furthest points are kept per level d in an Int32Array of length d+3:
// slot j+1 holds diagonal k = 2j - d (j in 0..d), where the value is x,
// the old lines consumed (y = x - k new lines consumed); slots 0 and
// d+2 are -1 sentinels, and -1 also marks a diagonal no valid path
// reaches. The deletion predecessor of (d, j) is slot j of level d-1,
// the insertion predecessor slot j+1.
function middleRuns(a, n, b, m) {
  if (n === 0 && m === 0) return [];
  const levels = [];
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) { x++; y++; }
  const level0 = new Int32Array(3);
  level0[0] = -1; level0[1] = x; level0[2] = -1;
  levels.push(level0);
  let finalD = x === n && y === m ? 0 : -1;
  if (finalD < 0) {
    const maxD = n + m;
    outer:
    for (let d = 1; d <= maxD; d++) {
      const prev = levels[d - 1];
      const cur = new Int32Array(d + 3);
      cur[0] = -1;
      cur[d + 2] = -1;
      let k = -d;
      for (let j = 0; j <= d; j++, k += 2) {
        // Deletion: predecessor consumed one fewer old line; valid while
        // it has an old line left to consume.
        const xpDel = prev[j];
        const xDel = xpDel >= 0 && xpDel < n ? xpDel + 1 : -1;
        // Insertion: predecessor consumed one fewer new line; valid
        // while the new-line count after inserting (xp - k) is <= m.
        const xpIns = prev[j + 1];
        const xIns = xpIns >= 0 && xpIns - k <= m ? xpIns : -1;
        if (xDel < 0 && xIns < 0) { cur[j + 1] = -1; continue; }
        let sx = xDel >= xIns ? xDel : xIns; // furthest old-ward; deletion wins ties
        let sy = sx - k;
        while (sx < n && sy < m && a[sx] === b[sy]) { sx++; sy++; }
        cur[j + 1] = sx;
        if (sx === n && sy === m) { levels.push(cur); finalD = d; break outer; }
      }
      levels.push(cur);
    }
  }
  if (finalD < 0) throw new Error("diff search did not reach both ends");
  // Backtrack from (n, m), merging consecutive equal ops into runs as we
  // go (collected in reverse, flipped at the end).
  const runs = [];
  const emit = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  let cx = n;
  let k = n - m;
  for (let d = finalD; d >= 1; d--) {
    const prev = levels[d - 1];
    const j = (k + d) / 2;
    const xpDel = prev[j];
    const xDel = xpDel >= 0 && xpDel < n ? xpDel + 1 : -1;
    const xpIns = prev[j + 1];
    const xIns = xpIns >= 0 && xpIns - k <= m ? xpIns : -1;
    if (xDel >= xIns) {
      emit(KEEP, cx - xDel);
      emit(DEL, 1);
      cx = xDel - 1;
      k -= 1;
    } else {
      emit(KEEP, cx - xIns);
      emit(INS, 1);
      cx = xIns;
      k += 1;
    }
  }
  emit(KEEP, cx);
  runs.reverse();
  return runs;
}

export function run(input) {
  if (input === null || typeof input !== "object" ||
      typeof input.old !== "string" || typeof input.new !== "string") {
    throw new TypeError("input must be { old, new }, two strings");
  }
  const intern = { nl: new Map(), bare: new Map(), next: 0 };
  const A = scan(input.old, intern);
  const B = scan(input.new, intern);
  const n = A.count;
  const m = B.count;
  const aIds = A.ids;
  const bIds = B.ids;

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix &&
         aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const midA = aIds.subarray(prefix, n - suffix);
  const midB = bIds.subarray(prefix, m - suffix);
  for (const r of middleRuns(midA, midA.length, midB, midB.length)) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Group consecutive deletions/insertions between kept lines into
  // change runs, each anchored at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (!c || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  // Hunks: change runs at most 2*CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h ? h[h.length - 1] : undefined;
    if (prev && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = ["makefun-diff/1 old=" + n + " new=" + m + " hunks=" + hunks.length +
               " deleted=" + deleted + " inserted=" + inserted + "\n"];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push("@ " + (oldStart + 1) + " " + (oldEnd - oldStart) + " " +
             (newStart + 1) + " " + (newEnd - newStart) + "\n");
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) pushLine(out, "=", A, at);
      for (let i = 0; i < c.dels; i++) pushLine(out, "-", A, c.o + i);
      for (let i = 0; i < c.ins; i++) pushLine(out, "+", B, c.p + i);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushLine(out, "=", A, at);
  }
  return out.join("");
}

// One patch body line: op char, the line itself (with its newline when
// it has one), and a "%" line after a line that ends its text bare.
// Only a text's final line can be bare.
function pushLine(out, op, text, i) {
  const part = text.parts[i];
  if (text.bare && i === text.count - 1) out.push(op + part + "\n%\n");
  else out.push(op + part + "\n");
}
