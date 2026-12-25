/**
 * Diagnostic codes of a loop: `x-ofs.loop`, `x-ofs.poll.watch` and `x-ofs.poll.landed` in an
 * automation's file (docs/improve.md, "Loops that start tasks"; docs/review.md). Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const WATCH_CODES = {
  "automations/unknown-loop": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary: "`x-ofs.loop` is not `self-improvement` or `qa`.",
  },
  "automations/poll-run-and-watch": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll` has more than one of `run`, `watch` and `landed`; its items come from exactly one of them.",
  },
  "automations/landed-without-stage": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll.landed` in a factory without a stage that sets `x-ofs.checkMerged`: there is nothing that could check a merged change.",
    postExpansion: true,
  },
  "automations/watch-not-one": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll.watch` has both `problems` and `grades`, or neither; it counts exactly one of them.",
  },
  "automations/watch-with-claim": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll` has `claim` beside `watch` or `landed`: what they find is in the factory's own log, so there is no source to claim it in.",
  },
  "automations/watch-unknown-problem": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll.watch.problems` is neither `any` nor a signal of the factory's log (docs/improve.md, \"Signals\"). A plugin's signal cannot be watched.",
  },
  "automations/watch-unknown-scorer": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary: "`x-ofs.poll.watch.grades` is not a directory under `scorers/`.",
  },
  "automations/watch-unknown-stage": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll.watch.at` is not a stage of the expanded blueprint, or, with `grades`, not a stage the scorer grades.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
