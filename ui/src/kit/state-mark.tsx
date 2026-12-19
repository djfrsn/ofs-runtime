/**
 * A state that is not a task's status, shown as a symbol and a word: a trial's outcome, a
 * scorer's validation, a proposal's state, whether a person acted. Never colour alone: the
 * symbol's outline differs for each state and the word says it. The symbol is decoration (hidden
 * from a screen reader); the word is what is read.
 *
 * Three frames: `none` (a symbol and a word in the line), `status` (framed like a status badge)
 * and `badge` (a badge, in one of its tones). Colour, where there is any, follows `emphasis`:
 * `attention` takes the accent and is kept for what waits for a person.
 */
import type { ReactNode } from "react";
import type { DataAttributes } from "./attributes.ts";
import { Badge, type BadgeTone } from "./badge.tsx";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icons.tsx";

export type MarkFrame = "none" | "status" | "badge";
export type MarkEmphasis = "plain" | "attention" | "quiet";

const WORD_INK = {
  plain: "text-ink-2",
  attention: "text-accent-ink",
  quiet: "text-muted",
} satisfies { readonly [E in MarkEmphasis]: string };

const FRAME = {
  none: "inline-flex items-center gap-2xs",
  status:
    "inline-flex items-center gap-2xs whitespace-nowrap rounded-status frame-status border-line bg-status p-status font-medium",
  badge: "inline-flex",
} satisfies { readonly [F in MarkFrame]: string };

export function StateMark(
  props: DataAttributes & {
    /** The state's symbol: a shape (`disc-tick`, `square-cross`…) or any kit icon. */
    readonly symbol: IconName;
    /** The state in words. */
    readonly word: ReactNode;
    /** What the symbol stands for, in its `data-icon` (`outcome-pass`); the symbol's name if not. */
    readonly meaning?: string;
    readonly frame?: MarkFrame;
    readonly emphasis?: MarkEmphasis;
    /** The badge's tone, when `frame` is `badge`. */
    readonly tone?: BadgeTone;
    /** The word in a heavier weight (an outcome in a grid). */
    readonly strong?: boolean;
    /** What the state means, in the tooltip. */
    readonly title?: string;
    /** The mark's slot (`state-mark` by default) and its word's (`<slot>-word` by default). */
    readonly slot?: string;
    readonly wordSlot?: string;
  },
) {
  const {
    symbol,
    word,
    meaning,
    frame = "none",
    emphasis = "plain",
    tone,
    strong,
    title,
    slot = "state-mark",
    wordSlot,
    ...data
  } = props;
  const icon = (
    <Icon name={symbol} meaning={meaning} size={frame === "badge" ? 12 : 14} />
  );
  const words = <span data-slot={wordSlot ?? `${slot}-word`}>{word}</span>;
  return (
    <span
      {...data}
      data-slot={slot}
      title={title}
      className={cx(
        FRAME[frame],
        WORD_INK[emphasis],
        strong === true && "font-semibold",
      )}
    >
      {frame === "badge" ? (
        <Badge tone={tone ?? "neutral"} iconNode={icon}>
          {words}
        </Badge>
      ) : (
        <>
          <span
            className={
              emphasis === "attention"
                ? "inline-flex text-accent"
                : "inline-flex"
            }
          >
            {icon}
          </span>
          {words}
        </>
      )}
    </span>
  );
}
