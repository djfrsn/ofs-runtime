// What to do about a commit that broke the target branch. This file is the factory author's:
// `mend.mjs` gathers the facts and acts, this only decides (docs/delivery.md, "The strategy").
//
// The contract. One JSON object, the facts, on standard input. One word on standard output:
//   revert   undo the commit now; it lands like any change of this factory
//   fix      an implementer fixes forward, then review and landing as for any task
//   ask      a person decides at a gate that shows the facts
// Any other output, a non-zero exit code, or no answer within the limit counts as `ask`. A
// `revert` that does not apply cleanly, or does not turn the check green, becomes `fix`.
//
// The facts: target, tip, red (the branch, its newest commit, the red commit); check, jobs, url,
// rerun, decidedBy (what failed, what running it again gave, and the job that settled it, where one
// did); suspect { sha, title, author, files, task }; suspects, found (how it was found); revert
// { applies, passes, why }; landedAfter (the commits on top of it). When the commit was not found,
// a person is asked and this is not run.
//
// One's own, for example: fix forward when a migration may have run already, else revert.
//   import { readFileSync } from "node:fs";
//   const { suspect } = JSON.parse(readFileSync(0, "utf8"));
//   const migrated = suspect.files.some((file) => file.startsWith("migrations/"));
//   process.stdout.write(migrated ? "fix" : "revert");
//
// As shipped a person is asked every time. `strategy.revert-first.mjs` and
// `strategy.fix-first.mjs` are two others; MEND_STRATEGY in factory.yaml names the one in use.
process.stdout.write("ask\n");
