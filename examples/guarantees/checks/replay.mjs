// A replay: what was recorded goes through the application again and must come out the same.
import { readFileSync } from "node:fs";
import { slug } from "../slug.mjs";

const recorded = JSON.parse(readFileSync("checks/recorded.json", "utf8"));
for (const { title, address } of recorded)
  if (slug(title) !== address) {
    console.error(`"${title}" gave "${slug(title)}", published as "${address}"`);
    process.exitCode = 1;
  }
