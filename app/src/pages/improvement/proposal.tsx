/**
 * One proposal of an older version on a page of its own: what the agent found, the changes it made line by line, what
 * was checked of them, the signals behind them, and beside those the answer and its history.
 */
import { useQuery } from "@tanstack/react-query";
import { ModelWords } from "../../kit/agent-mark.tsx";
import { Section, Words } from "../../kit/card.tsx";
import { Ago, CaseStatus, KindBadge } from "../../kit/case-list.tsx";
import { Command } from "../../kit/command.tsx";
import { ErrorNotice, LoadingWord } from "../../kit/data-state.tsx";
import { type Entry, EntryList } from "../../kit/entry-list.tsx";
import { timeText } from "../../kit/format.ts";
import { Stack } from "../../kit/layout.tsx";
import { PairList, type PairRow } from "../../kit/meter-list.tsx";
import { FactLine, PageHead } from "../../kit/page-head.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { Text } from "../../kit/text.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { Answer } from "./answer.tsx";
import { Checks, Compare, TheChange } from "./change.tsx";
import { Signals } from "./evidence.tsx";
import { History, NotBuiltMerged } from "./history.tsx";
import { detailQuery, type ProposalData, proposalQuery } from "./reads.ts";
import { evidenceText, nameOf, stateOf, titleOf } from "./words.ts";

/** Who started it, as the record says: a person at a terminal, or something that is not one. */
function startedBy({ by, channel, interactive }: ProposalData): string {
  const who = by || "someone not recorded";
  if (channel === "") return `started by ${who}`;
  return interactive
    ? `started by ${who} at a terminal (${channel})`
    : `started by ${who} through ${channel}, not at a terminal`;
}

function Found({ data }: { readonly data: ProposalData }) {
  const { refusals, proposal } = data;
  const refused = proposal.state === "refused";
  // The first line of what the agent said is the page's title; the rest stands here.
  const [first = "", ...rest] = data.summary.trim().split("\n");
  const more = rest.join("\n").trim();
  const summary =
    first === titleOf(proposal) && more !== "" ? more : data.summary;
  return (
    <Section
      title={refused ? "Why it was refused" : "What it found"}
      look="rows"
    >
      <Words>
        {summary.trim() !== "" && <Text text={summary} />}
        {summary.trim() === "" && !refused && (
          <Text look="note" text="The agent's session left no summary." />
        )}
        {refused && (
          <Text text="A proposal may not loosen a control, so the runtime refused each turn and kept nothing:" />
        )}
      </Words>
      {refusals.length > 0 && (
        <EntryList
          label="What the runtime refused, turn by turn"
          empty=""
          entries={refusals.map(({ turn, rule, message }) => ({
            id: `${turn} ${rule}`,
            title: `Turn ${turn}`,
            end: rule,
            lines: [{ text: message }],
          }))}
        />
      )}
    </Section>
  );
}

function Changes({ data }: { readonly data: ProposalData }) {
  const { changes, proposal } = data;
  const { where } = proposal;
  if (changes.length === 0) return null;
  const kept =
    where.kind === "branch"
      ? `on branch ${where.branch} of ${nameOf(where.repository)}`
      : "in the patch file of its record";
  return (
    <Section
      title="Changes"
      look="rows"
      beside={<CountPill count={changes.length} label="changes" />}
      under={<Text look="note" text={`To the factory's files, ${kept}.`} />}
    >
      <EntryList
        label="What the proposal changes"
        empty=""
        entries={changes.map(
          ({ file, why, prevents }): Entry => ({
            id: `${file} ${why}`,
            title: file,
            mono: true,
            lines: [
              { text: why },
              { label: "Expected to prevent", text: prevents },
            ],
          }),
        )}
      />
    </Section>
  );
}

const when = (at: string) => (at === "" ? "not recorded" : timeText(at));

function factsOf(data: ProposalData): PairRow[] {
  const { proposal, session, dismissed } = data;
  const { where } = proposal;
  const pairs: PairRow[] = [
    { label: "Proposal", value: proposal.id, mono: true },
    { label: "Pattern", value: proposal.pattern.id, mono: true },
    { label: "Worker", value: session.worker, mono: true },
    {
      label: "Model",
      value: <ModelWords text={session.model} />,
      note: `on ${session.adapter}`,
    },
  ];
  if (where.kind === "branch")
    pairs.push(
      { label: "Branch", value: where.branch, mono: true },
      { label: "Repository", value: nameOf(where.repository) },
    );
  if (where.kind === "patch")
    pairs.push({ label: "Patch file", value: nameOf(where.file), mono: true });
  pairs.push(
    { label: "Started", value: when(proposal.createdAt) },
    { label: "Cost", value: proposal.cost },
  );
  if (dismissed !== undefined)
    pairs.push({ label: "Dismissed", value: when(dismissed.at) });
  return pairs;
}

/** The lines under the title: its state, who started it and when, and what it is made from. */
function Standing({
  data,
  now,
}: {
  readonly data: ProposalData;
  readonly now: string;
}) {
  const { proposal } = data;
  const { evidence } = proposal;
  return (
    <>
      <FactLine
        icon="clock"
        parted
        before={
          <>
            <CaseStatus {...stateOf(proposal)} />
            <KindBadge kind="factory" />
          </>
        }
        facts={[
          startedBy(data),
          <Ago key="at" at={proposal.createdAt || null} now={now} />,
        ]}
      />
      <FactLine
        facts={[
          evidence === undefined
            ? ""
            : evidenceText(evidence.signals, evidence.tasks),
          proposal.pattern.label,
        ]}
      />
    </>
  );
}

export function ProposalPage(props: {
  readonly factory: string;
  readonly id: string;
  /** The name of the page it is a place of. */
  readonly back: string;
}) {
  const { factory, id } = props;
  const { ask, now } = useServices();
  const { data, isError } = useQuery(proposalQuery(ask, factory, id));
  // Asked beside the proposal: the page stands without it, and fills in when it comes.
  const asked = useQuery(detailQuery(ask, factory, id));
  // A read that failed is shown as one the server does not have: the page says so and goes on.
  const detail = asked.isError ? null : asked.data;
  const back = { text: props.back, to: pageAddress(factory, "improvement") };
  if (data === undefined)
    return (
      <Stack gap="large">
        <PageHead back={back} title={`Proposal ${id}`} />
        {isError ? (
          <ErrorNotice
            what="The record of this proposal cannot be read."
            next="It may have been removed, or the address has a mistake in it. The command prints the records there are."
            action={<Command command="ofs improve list" />}
          />
        ) : (
          <div role="status">
            <LoadingWord label="Loading the proposal" />
          </div>
        )}
      </Stack>
    );
  const { state, where } = data.proposal;
  const time = now().toISOString();
  return (
    <Stack gap="large">
      <PageHead back={back} title={titleOf(data.proposal)}>
        <Standing data={data} now={time} />
      </PageHead>
      <WithAside
        label="Your answer, and what the record says"
        aside={
          <>
            <Answer data={data} factory={factory} />
            <History data={data} detail={detail} now={time} />
            <PairList pairs={factsOf(data)} />
          </>
        }
      >
        <Found data={data} />
        <Changes data={data} />
        <TheChange data={data} detail={detail} />
        {where.kind !== "none" && <Checks data={data} />}
        <Signals data={data} detail={detail} factory={factory} />
        <Compare data={data} detail={detail} />
        {state === "merged" && <NotBuiltMerged />}
      </WithAside>
    </Stack>
  );
}
