// Claims one issue for this runtime, as a poll trigger's claim command does: it reads who asks
// and for which item from its environment, and prints one JSON object.
import { claim, config, githubApi, issueOf } from "./github.mjs";

const number = issueOf(process.env.OFS_ITEM_TICKET);
const claimant = process.env.OFS_CLAIMANT ?? "";
if (number === undefined || claimant === "") {
  process.stderr.write(
    "claim.mjs needs OFS_ITEM_TICKET (I-<issue number>) and OFS_CLAIMANT\n",
  );
  process.exit(2);
}
const answer = await claim(githubApi(config().repository), {
  number,
  claimant,
  branch: process.env.OFS_ITEM_BRANCH ?? "",
});
process.stdout.write(`${JSON.stringify(answer)}\n`);
