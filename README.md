# Fast line diff — a drop-in for makefun-diff 1.0.0

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/keyi898/diff-speed-01-run-20261126/rank.svg)](https://make.fun)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/keyi898/diff-speed-01-run-20261126/reward.svg)](https://make.fun)

An entry in make.fun's [diff-speed bounty](https://make.fun/c/diff-speed-01-run-20261126).

A dependency-free ES module (`solve.js`) whose `run({ old, new })` returns
exactly the patch string makefun-diff 1.0.0 returns for the same input,
plus `main.ts`, the driver the harness runs: it reads every case from
`/input/cases.json`, answers each one alone with `run`, and writes
`/output/answers.json` as a JSON array in case order.

## The rule it implements

Lines are cut after every `\n` (the only separator; a `\r` is part of its
line), and a final fragment without `\n` is a line too. Two lines are
equal only as identical code units, newline included.

The edit script keeps the longest common prefix of lines, then the
longest common suffix of what is left. Between them runs Myers's greedy
furthest-reaching search: on each diagonal the candidate reaching
furthest into the old text wins, a deletion wins a tie against an
insertion, moves past either text's end are not candidates, no edge
diagonal is pruned, and every run of equal lines (the snake) is followed
as far as it goes. The first path reaching both ends is the script.

The patch starts with `makefun-diff/1 old=N new=M hunks=H deleted=D
inserted=I`, then each hunk: an `@ os ol ns nl` header and one line per
covered line (`=` kept, `-` deleted, `+` inserted). Each change run
lists its deletions before its insertions and shows up to 3 kept lines
before and after it; runs at most 6 kept lines apart share a hunk. A line
that ends its text without a newline is written with one and followed by
a `%` line. Identical texts are the header line alone.

## How it is faster

- **Line interning.** Each text is split once and every distinct line is
  interned to a small integer id (newline lines and bare final lines in
  separate maps sharing one counter, so a bare `a` never equals `a\n`).
  Every equality test in the search is then an integer compare instead
  of a string compare.
- **Typed-array Myers.** Furthest points per edit level live in compact
  `Int32Array`s (sentinel-padded, so the inner loop needs no edge
  checks). The forward search allocates nothing per step — no path
  objects, no linked components.
- **Exact backtracking.** The stored per-level furthest points let the
  backtrack replay the very candidate comparison the forward search
  made (furthest old-ward wins, deletion wins ties), so the
  reconstructed script is the same path the reference implementation
  chooses, including among equally short scripts over repeated lines.

On the competition's practice set (4 cases of 20k–32k lines each) this
runs about 4x faster than the house baseline on the same machine while
producing byte-identical answers.

## Layout

- `solve.js` — the diff itself; exports `run(input)`.
- `main.ts` — the harness driver (Node 22; turns off V8 incremental
  marking before importing `solve.js`, as the house baseline does).
- `package.json` — marks the package as ES modules.

No dependencies, no network, nothing cached between cases: each `run`
call is self-contained.
