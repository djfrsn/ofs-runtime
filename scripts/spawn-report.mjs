// Summarises a spawn log written by test/helpers/count-spawns.ts:
//   OFS_SPAWN_LOG=/path/log.tsv npx vitest run test/<dir>
//   node scripts/spawn-report.mjs /path/log.tsv
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2] ?? "", "utf8")
  .split("\n")
  .filter((l) => l !== "");
const byFile = new Map();
const byProgram = new Map();
for (const line of lines) {
  const [file = "?", program = "?"] = line.split("\t");
  byFile.set(file, (byFile.get(file) ?? 0) + 1);
  byProgram.set(program, (byProgram.get(program) ?? 0) + 1);
}
const sorted = (m) => [...m].toSorted((a, b) => b[1] - a[1]);
console.log(`total launches: ${lines.length}`);
console.log("\nper program");
for (const [k, n] of sorted(byProgram))
  console.log(`${String(n).padStart(6)}  ${k}`);
console.log("\nper test file");
for (const [k, n] of sorted(byFile))
  console.log(`${String(n).padStart(6)}  ${k}`);
