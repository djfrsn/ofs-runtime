// Lists the open issues with the label, one JSON object per line, as a poll trigger's command
// does. An issue another runtime claimed stays listed: the claim command says who holds it, and
// the poll's record then shows it as skipped.
import { config, gh, itemsOf } from "./github.mjs";

const { repository, label } = config();
const out = gh([
  "--method",
  "GET",
  `repos/${repository}/issues`,
  "-f",
  "state=open",
  "-f",
  `labels=${label}`,
  "-f",
  "per_page=50",
]);
for (const item of itemsOf(JSON.parse(out), label))
  process.stdout.write(`${JSON.stringify(item)}\n`);
