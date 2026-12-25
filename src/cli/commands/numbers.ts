import type { NumbersFlags } from "../actions/numbers.js";
import type { CliCommand } from "../context.js";

/** `ofs numbers [--factory F] [--since <time>] [--json]`: time, cost and agent hours by place. */
export const numbersCommand: CliCommand = {
  register(program, context) {
    program
      .command("numbers")
      .description(
        "Say how much time, cost and agent hours a factory's turns and commands took, by the place they ran at (reads only)",
      )
      .option("--factory <factory>", "factory name, id or path")
      .option(
        "--since <time>",
        "only what returned since this time (ISO date or time, or 90m, 12h, 7d, 2w)",
      )
      .option("--json", "print the numbers as JSON, with what each means")
      .action(async (opts: NumbersFlags) => {
        const { numbersAction } = await import("../actions/numbers.js");
        await numbersAction(context, opts);
      });
  },
};
