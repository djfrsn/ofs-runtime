// A measure: the last line it prints is JSON, and the guarantee's `path` leads to the number.
import { readFileSync } from "node:fs";

const open = readFileSync("slug.mjs", "utf8").match(/\/\/ TODO/g) ?? [];
console.log(JSON.stringify({ todos: { open: open.length } }));
