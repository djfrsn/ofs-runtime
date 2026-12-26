// A strategy that never undoes landed work: always `fix`, so an implementer repairs forward.
//
// The contract is the one of `strategy.mjs`: the facts as JSON on standard input, one word on
// standard output (`revert`, `fix` or `ask`; anything else counts as `ask`).
process.stdout.write("fix\n");
