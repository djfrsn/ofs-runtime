/**
 * The factory's proposals, newest first: the state, the id (a button that opens it below, its
 * `aria-expanded` saying whether it is the one open), the pattern, where the change is, the cost
 * the record states or "not reported", when it was started, and the first line of its summary.
 */
import type { ImproveProposalRowView } from "../../../../src/ui/server/api-types.ts";
import { NOT_REPORTED, stamp } from "../../format.ts";
import { CountBadge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import type { IconName } from "../../kit/icons.tsx";
import { StateMark } from "../../kit/state-mark.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { STATE_MEANING, STATE_WORDS } from "./words.ts";

type ProposalState = ImproveProposalRowView["state"];

/** Each state's own symbol, so a state never relies on colour. */
const STATE_SYMBOL = {
  open: "ring-half",
  merged: "disc-tick",
  dismissed: "ring-slash",
  refused: "square-cross",
} satisfies { readonly [S in ProposalState]: IconName };

/**
 * A proposal's state: a symbol and a word. An open proposal is the one that waits for a person,
 * so it alone takes the accent.
 */
export function ProposalStateMark(props: { readonly state: ProposalState }) {
  const { state } = props;
  return (
    <StateMark
      frame="status"
      slot="proposal-state"
      wordSlot="proposal-state-label"
      data-state={state}
      symbol={STATE_SYMBOL[state]}
      meaning={`proposal-${state}`}
      emphasis={state === "open" ? "attention" : "plain"}
      title={STATE_MEANING[state]}
      word={STATE_WORDS[state]}
    />
  );
}

/** The record's cost, or the words that say it was not reported (never a zero). */
export function CostText(props: { readonly cost: string }) {
  const missing = props.cost === NOT_REPORTED;
  return (
    <span
      data-slot="proposal-cost"
      data-missing={missing ? "true" : undefined}
      className={cx(
        "whitespace-nowrap",
        missing ? "text-muted italic" : "tabular-nums",
      )}
    >
      {props.cost}
    </span>
  );
}

function Where(props: { readonly row: ImproveProposalRowView }) {
  const { where } = props.row;
  switch (where.kind) {
    case "branch":
      return (
        <span className="font-mono break-all">{`branch ${where.branch}`}</span>
      );
    case "patch":
      return (
        <span className="font-mono break-all">{`patch ${where.file}`}</span>
      );
    case "none":
      return <span className="text-muted">nothing was kept</span>;
  }
}

function Row(props: {
  readonly row: ImproveProposalRowView;
  readonly selected: boolean;
  readonly onOpen: (id: string) => void;
}) {
  const { row } = props;
  return (
    <li
      data-slot="proposal-row"
      data-proposal={row.id}
      data-state={row.state}
      className="frame-t border-line px-md py-xs first:border-t-0"
    >
      <div className="flex flex-wrap items-center gap-x-sm gap-y-3xs text-sm text-ink-2">
        <ProposalStateMark state={row.state} />
        <button
          type="button"
          data-slot="proposal-open"
          data-key={`proposal:${row.id}`}
          aria-expanded={props.selected}
          onClick={() => props.onOpen(row.id)}
          className={cx(
            "focus-ring cursor-pointer rounded-button frame-button px-xs font-mono text-sm",
            props.selected
              ? "border-line-strong bg-surface-alt font-semibold text-ink"
              : "border-transparent bg-transparent text-ink hover:bg-surface-alt",
          )}
        >
          {row.id}
        </button>
        <span>
          <span className="text-muted">pattern </span>
          <span className="font-mono">{row.pattern.id}</span>
        </span>
        <span className="min-w-0 max-w-100 truncate" title={row.pattern.label}>
          {row.pattern.label}
        </span>
        <Where row={row} />
        <span className="whitespace-nowrap">
          cost <CostText cost={row.cost} />
        </span>
        <span className="whitespace-nowrap text-muted">
          {stamp(row.createdAt)}
        </span>
      </div>
      {row.summary === "" ? null : (
        <p data-slot="proposal-summary" className="m-0 mt-3xs break-words">
          {row.summary}
        </p>
      )}
    </li>
  );
}

export function ProposalList(props: {
  readonly proposals: readonly ImproveProposalRowView[];
  readonly selected: string;
  readonly onOpen: (id: string) => void;
}) {
  const { proposals } = props;
  return (
    <section aria-labelledby="improve-proposals" data-slot="proposals">
      <SectionTitle id="improve-proposals">
        Proposals
        <CountBadge count={proposals.length} what="proposals" />
      </SectionTitle>
      {proposals.length === 0 ? (
        <p className="m-0 text-muted">
          Nobody has started a proposal in this factory yet. A candidate above
          carries the command that starts one.
        </p>
      ) : (
        <>
          <p className="m-0 mb-xs text-sm text-muted">
            Newest first. A proposal is never merged by the runtime: you read
            it, test it if you want, and merge it with git.
          </p>
          <ul
            aria-labelledby="improve-proposals"
            data-slot="proposal-list"
            className="m-0 list-none rounded-card frame border-line bg-surface p-0"
          >
            {proposals.map((row) => (
              <Row
                key={row.id}
                row={row}
                selected={row.id === props.selected}
                onOpen={props.onOpen}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
