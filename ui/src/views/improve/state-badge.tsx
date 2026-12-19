/**
 * A proposal's state: a symbol and a word, so it never relies on colour. Each state has its own
 * symbol — a half-filled ring (open), a disc with a tick (merged), a slashed ring (dismissed), a
 * square with a cross (refused) — drawn as the kit draws a task's status. An open proposal is the
 * one that waits for a person, so it alone takes the accent.
 */
import type { ReactNode } from "react";
import type { ImproveProposalRowView } from "../../../../src/ui/web/api-types.ts";
import { cx } from "../../kit/cx.ts";
import { STATE_MEANING, STATE_WORDS } from "./words.ts";

type ProposalState = ImproveProposalRowView["state"];

const LINE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function symbol(state: ProposalState): ReactNode {
  switch (state) {
    case "open":
      return (
        <>
          <circle cx={8} cy={8} r={5.2} {...LINE} />
          <path d="M8 2.8 A5.2 5.2 0 0 1 8 13.2 Z" fill="currentColor" />
        </>
      );
    case "merged":
      return (
        <>
          <circle cx={8} cy={8} r={6} fill="currentColor" />
          <path
            d="M5.2 8.2 7.1 10 10.9 6"
            fill="none"
            className="stroke-surface"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case "dismissed":
      return (
        <>
          <circle cx={8} cy={8} r={5.2} {...LINE} />
          <line x1={4.4} y1={11.6} x2={11.6} y2={4.4} {...LINE} />
        </>
      );
    case "refused":
      return (
        <>
          <rect
            x={2.2}
            y={2.2}
            width={11.6}
            height={11.6}
            rx={2}
            fill="currentColor"
          />
          <path
            d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"
            className="stroke-surface"
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </>
      );
  }
}

export function ProposalStateBadge(props: { readonly state: ProposalState }) {
  const open = props.state === "open";
  return (
    <span
      data-slot="proposal-state"
      data-state={props.state}
      title={STATE_MEANING[props.state]}
      className={cx(
        "inline-flex items-center gap-2xs whitespace-nowrap rounded-status frame-status border-line bg-status p-status font-medium",
        open ? "text-accent-ink" : "text-ink-2",
      )}
    >
      <svg
        viewBox="0 0 16 16"
        width={14}
        height={14}
        aria-hidden="true"
        focusable="false"
        data-slot="icon"
        data-icon={`proposal-${props.state}`}
        className={cx("inline-block flex-none", open && "text-accent")}
      >
        {symbol(props.state)}
      </svg>
      <span data-slot="proposal-state-label">{STATE_WORDS[props.state]}</span>
    </span>
  );
}
