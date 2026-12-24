// A strategy that makes the target green first and repairs later: always `revert`.
//
// The contract is the one of `strategy.mjs`: the facts as JSON on standard input, one word on
// standard output (`revert`, `fix` or `ask`; anything else counts as `ask`). `mend.mjs` turns
// this answer into `fix` when the revert does not apply cleanly or the check still fails with it.
process.stdout.write("revert\n");
