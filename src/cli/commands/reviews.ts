import { REVIEW_DEFINITIONS } from "../../numbers/review-definitions.js";
import type { ReviewsFlags } from "../actions/reviews.js";
import type { CliCommand } from "../context.js";

const definitions = Object.values(REVIEW_DEFINITIONS)
  .map((text) => `  - ${text}\n`)
  .join("");

/** `ofs reviews [--factory F] [--since <time>] [--json]`: what a factory's reviews find, take and cost. */
export const reviewsCommand: CliCommand = {
  register(program, context) {
    program
      .command("reviews")
      .description(
        "Say how well, how fast and at what cost a factory's reviews work, by reviewer model and risk tier (reads only)",
      )
      .option("--factory <factory>", "factory name, id or path")
      .option(
        "--since <time>",
        "only what happened since this time (ISO date or time, or 90m, 12h, 7d, 2w)",
      )
      .option("--json", "print every number as JSON, with the tasks behind it")
      .addHelpText("after", `\nWhat the numbers mean:\n${definitions}`)
      .action(async (opts: ReviewsFlags) => {
        const { reviewsAction } = await import("../actions/reviews.js");
        await reviewsAction(context, opts);
      });
  },
};
