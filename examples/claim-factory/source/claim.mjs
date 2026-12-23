// The claim command of the source, as a poll trigger runs it: it reads who asks, for which item
// and what for (`OFS_CLAIM_ACTION`: `claim`, which also renews, or `end`) from its environment.
// For a claim it prints one JSON object.
import { claim, config, end, githubApi, issueOf } from "./github.mjs";

const env = process.env;
const number = issueOf(env.OFS_ITEM_TICKET);
const claimant = env.OFS_CLAIMANT ?? "";
if (number === undefined || claimant === "") {
  process.stderr.write(
    "claim.mjs needs OFS_ITEM_TICKET (I-<issue number>) and OFS_CLAIMANT\n",
  );
  process.exit(2);
}
const api = githubApi(config().repository);
const ask = { number, claimant, branch: env.OFS_ITEM_BRANCH ?? "" };
if (env.OFS_CLAIM_ACTION === "end") {
  await end(api, {
    ...ask,
    status: env.OFS_TASK_STATUS ?? "",
    reason: env.OFS_TASK_REASON ?? "",
    pullRequest: env.OFS_TASK_PULL_REQUEST ?? "",
  });
} else {
  const leaseSeconds = Number(env.OFS_CLAIM_LEASE_SECONDS);
  const answer = await claim(
    api,
    Number.isFinite(leaseSeconds) && leaseSeconds > 0
      ? { ...ask, leaseSeconds }
      : ask,
  );
  process.stdout.write(`${JSON.stringify(answer)}\n`);
}
