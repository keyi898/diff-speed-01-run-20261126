// Entry driver: reads every case from /input/cases.json, answers each
// one alone with run() from solve.js, and writes /output/answers.json as
// a JSON array in case order. Outside a container, MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";

// Turn off V8 incremental marking before solve.js loads, so all of its
// work runs under the same flag the house baseline uses.
setFlagsFromString("--no-incremental-marking");

const { run } = (await import(new URL("./solve.js", import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const cases = JSON.parse(
  readFileSync(join(inputDir, "cases.json"), "utf8"),
) as { id: string; input: unknown }[];

const answers: unknown[] = new Array(cases.length);
for (let i = 0; i < cases.length; i++) answers[i] = run(cases[i].input);
writeFileSync(join(outputDir, "answers.json"), JSON.stringify(answers));
