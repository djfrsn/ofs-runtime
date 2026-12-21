// Lists the items of the inbox, one JSON object per line, as a poll trigger's command does.
// A real command would ask a tracker for open issues with a label instead.
import { readFileSync } from "node:fs";

process.stdout.write(
  readFileSync(new URL("issues.jsonl", import.meta.url), "utf8"),
);
