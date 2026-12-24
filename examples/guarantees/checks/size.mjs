// A measure: the last line it prints is a number.
import { statSync } from "node:fs";

console.log(statSync("slug.mjs").size);
