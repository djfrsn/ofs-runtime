/**
 * One proposal, opened (`proposal=<id>` in the address): the agent's summary, its facts (state,
 * pattern, where the change is, cost, when, who started it and the session it ran on), then why
 * it was refused, its changes, the diff, the bench commands and the dismiss command. It loads
 * on its own, once, when it is opened; the report above it follows the event feed.
 */
import { useEffect } from "react";
import type {
  ImproveProposalResponse,
  ImproveWhereView,
} from "../../../../src/ui/server/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { plural, stamp } from "../../format.ts";
import { ErrorBox } from "../../kit/alert.tsx";
import { Button } from "../../kit/button.tsx";
import { Panel } from "../../kit/card.tsx";
import { type KeyValue, KeyValueList } from "../../kit/key-value.tsx";
import { SectionTitle, Verbatim } from "../../kit/text.tsx";
import { Bench, Changes, Diff, Dismiss, Refusals } from "./proposal-blocks.tsx";
import { CostText, ProposalStateMark } from "./proposal-list.tsx";
import { improveProposalSchema } from "./schema.ts";

const PANEL_ID = "improve-proposal";

function WhereValue(props: { readonly where: ImproveWhereView }) {
  const { where } = props;
  switch (where.kind) {
    case "branch":
      return (
        <span className="break-all">
          <span className="font-mono">{where.branch}</span>
          <span className="text-muted"> in </span>
          <span className="font-mono">{where.repository}</span>
          {where.commit === undefined ? (
            <span className="text-muted"> — removed: no turn was accepted</span>
          ) : null}
        </span>
      );
    case "patch":
      return <span className="font-mono break-all">{where.file}</span>;
    case "none":
      return (
        <span className="text-muted">
          nothing was kept: the runtime removed the branch and the worktree
        </span>
      );
  }
}

function facts(data: ImproveProposalResponse): KeyValue[] {
  const row = data.proposal;
  const { session } = data;
  const how = data.interactive
    ? ", in an interactive terminal"
    : " — non-interactive";
  return [
    { term: "State", value: <ProposalStateMark state={row.state} /> },
    {
      term: "Pattern",
      value: (
        <>
          <span className="font-mono">{row.pattern.id}</span>{" "}
          {row.pattern.label}
        </>
      ),
    },
    {
      term: row.where.kind === "patch" ? "Patch file" : "Branch",
      value: <WhereValue where={row.where} />,
    },
    { term: "Cost", value: <CostText cost={row.cost} /> },
    { term: "Started", value: stamp(row.createdAt) },
    { term: "By", value: `${data.by} via ${data.channel}${how}` },
    {
      term: "Session",
      value: (
        <span className="font-mono">
          {`${session.worker} · ${session.adapter} · ${session.model} · at most ${plural(session.maxTurns, "turn")}`}
        </span>
      ),
    },
  ];
}

function Dismissed(props: { readonly data: ImproveProposalResponse }) {
  const { dismissed } = props.data;
  if (dismissed === undefined) return null;
  return (
    <p data-slot="proposal-dismissed" className="m-0 mt-md text-sm text-muted">
      {`Dismissed ${stamp(dismissed.at)} by ${dismissed.by}`}
      {dismissed.reason === undefined ? "" : `: ${dismissed.reason}`}
    </p>
  );
}

/** The proposal's heading, its id as it is in every theme, and the button that closes it. */
function Head(props: { readonly id: string; readonly onClose: () => void }) {
  return (
    <div
      data-slot="proposal-head"
      className="flex flex-wrap items-center justify-between gap-sm [&>[data-slot=proposal-title]]:m-0"
    >
      <SectionTitle id="improve-proposal-title" slot="proposal-title">
        <span>
          Proposal{" "}
          <Verbatim>
            <span className="font-mono">{props.id}</span>
          </Verbatim>
        </span>
      </SectionTitle>
      <Button variant="quiet" onPress={props.onClose}>
        Close
      </Button>
    </div>
  );
}

function Detail(props: {
  readonly data: ImproveProposalResponse;
  readonly onClose: () => void;
}) {
  const { data } = props;
  return (
    <>
      <Head id={data.proposal.id} onClose={props.onClose} />
      {data.summary === "" ? null : (
        <p data-slot="proposal-text" className="m-0 my-sm break-words">
          {data.summary}
        </p>
      )}
      <div className="frame-t border-line pt-sm">
        <KeyValueList items={facts(data)} />
      </div>
      <Refusals data={data} />
      <Changes data={data} />
      <Diff data={data} />
      <Bench data={data} />
      <Dismiss data={data} />
      <Dismissed data={data} />
    </>
  );
}

function proposalPath(factory: string, id: string): string {
  return `/api/improve/proposal/${encodeURIComponent(id)}?factory=${encodeURIComponent(factory)}`;
}

/**
 * The opened proposal. `focus` asks for the focus to move to it once it has loaded (it was opened
 * with a click or a key); a proposal opened from the address leaves the focus where it is.
 */
export function ProposalDetail(props: {
  readonly factory: string;
  readonly id: string;
  readonly focus: boolean;
  readonly onClose: () => void;
}) {
  // A proposal record does not change while it is read: it loads once, when it is opened.
  const resource = useResource(
    proposalPath(props.factory, props.id),
    improveProposalSchema,
    { follow: false },
  );
  const ready = resource.kind === "ready";
  useEffect(() => {
    if (ready && props.focus) document.getElementById(PANEL_ID)?.focus();
  }, [ready, props.focus]);
  return (
    <Panel
      id={PANEL_ID}
      tabIndex={-1}
      labelledBy="improve-proposal-title"
      data-state={ready ? resource.data.proposal.state : undefined}
    >
      {resource.kind === "loading" ? (
        <p id="improve-proposal-title" className="m-0 text-muted">
          Loading proposal {props.id}…
        </p>
      ) : null}
      {resource.kind === "failed" ? (
        <>
          <Head id={props.id} onClose={props.onClose} />
          <ErrorBox
            title="The proposal could not be loaded"
            message={resource.message}
          />
        </>
      ) : null}
      {ready ? <Detail data={resource.data} onClose={props.onClose} /> : null}
    </Panel>
  );
}
