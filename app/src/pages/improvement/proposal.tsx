/**
 * One proposal on a page of its own: what the agent found, the changes it made, the signals behind
 * them, how its diff is read and compared, and the answer, which is a command to copy.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Section, Words } from "../../kit/card.tsx";
import { Ago, CaseStatus, KindBadge } from "../../kit/case-list.tsx";
import { Command } from "../../kit/command.tsx";
import { ErrorNotice, LoadingWord } from "../../kit/data-state.tsx";
import { type Entry, EntryList } from "../../kit/entry-list.tsx";
import { timeText } from "../../kit/format.ts";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { PairList, type PairRow } from "../../kit/meter-list.tsx";
import { FactLine, PageHead } from "../../kit/page-head.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { pageAddress, taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { type ProposalData, proposalQuery } from "./reads.ts";
import {
  evidenceText,
  inRecord,
  inRepository,
  nameOf,
  namesPath,
  stateOf,
  titleOf,
} from "./words.ts";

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

/** The events behind the proposal's pattern, each a link into the timeline of its task. */
function Signals(props: {
  readonly data: ProposalData;
  readonly factory: string;
}) {
  const { events } = props.data;
  if (events.length === 0) return null;
  return (
    <Section
      title="Signals"
      look="rows"
      beside={<CountPill count={events.length} label="signals" />}
      under={
        <Text
          look="note"
          text="The events of the log the proposal is made from. Open one to see it in its task."
        />
      }
    >
      <EntryList
        label="The events behind the proposal"
        empty=""
        entries={events.map(
          ({ eventId, taskId }): Entry => ({
            id: eventId,
            title:
              taskId === "" ? "Its task is not recorded" : `Task ${taskId}`,
            to:
              taskId === ""
                ? undefined
                : taskAddress(props.factory, taskId, eventId),
            end: eventId,
            lines: [],
          }),
        )}
      />
    </Section>
  );
}

function Diff({ data }: { readonly data: ProposalData }) {
  const { diff, diffCommand, diffIn } = data;
  if (diff !== undefined)
    return (
      <Section title="Diff" look="rows">
        <Words>
          <Text kind="code" text={diff} />
        </Words>
      </Section>
    );
  if (diffCommand === undefined || namesPath(diffCommand)) return null;
  const place = diffIn === "record" ? inRecord(data) : inRepository(diffIn);
  return (
    <Section title="Diff" look="rows">
      <Words>
        <Text
          text={`The record holds no diff. Read it in your terminal${place}:`}
        />
        <Command command={diffCommand} />
      </Words>
    </Section>
  );
}

function Bench({ data }: { readonly data: ProposalData }) {
  const { note } = data.bench;
  // A server of an older version sends commands with folders of its machine: those are not shown.
  const commands = data.bench.commands.filter((one) => !namesPath(one));
  if (commands.length === 0 && note === undefined) return null;
  return (
    <Section title="Compare on the benchmark" look="rows">
      <Words>
        {commands.length > 0 && (
          <Text
            text={`These compare the factory as it is with the proposed one. They run agents and spend allowance, so they are yours to start${inRecord(data)}:`}
          />
        )}
        {commands.map((command) => (
          <Command key={command} command={command} />
        ))}
        {note !== undefined && <Text look="note" text={note} />}
      </Words>
    </Section>
  );
}

const READ_ONLY = (
  <span className="kit-fact-line">
    <Icon name="lock" size="small" />
    Read only
  </span>
);

/** Taking the change: the runtime merges nothing, so it is the reader's own git. */
function Approve({ data }: { readonly data: ProposalData }) {
  const { where } = data.proposal;
  if (where.kind !== "branch")
    return (
      <Text text="Its change is a patch file in the folder of the proposal's record. The runtime merges nothing: apply it to the factory's files by hand." />
    );
  return (
    <Stack gap="small">
      <Text text="The runtime merges nothing. Read the diff, then merge the branch yourself, in the repository's folder. Once its commit is in the current branch, this page says Merged." />
      <Command command={`git merge ${where.branch}`} />
    </Stack>
  );
}

/** The answer to an open proposal: the two the runtime has today as commands, one that is off. */
function OpenAnswer({ data }: { readonly data: ProposalData }) {
  const [chosen, setChosen] = useState("approve");
  const { dismissCommand } = data;
  return (
    <Tabs
      label="Your answer"
      look="segments"
      value={chosen}
      onChange={setChosen}
      items={[
        {
          value: "approve",
          label: "Approve",
          content: <Approve data={data} />,
        },
        {
          value: "back",
          label: "Send back",
          content: null,
          disabled: true,
          hint: "Not built yet",
        },
        {
          value: "reject",
          label: "Reject",
          content: (
            <Stack gap="small">
              <Text text="Dismissing marks the record and leaves the branch. Its signals are not counted again." />
              {dismissCommand !== undefined && (
                <Command command={dismissCommand} />
              )}
            </Stack>
          ),
        },
      ]}
    />
  );
}

/** What became of a proposal that is answered: there is nothing to answer it by. */
function answeredText(data: ProposalData): string {
  const { proposal, dismissed } = data;
  if (dismissed !== undefined) {
    const why = dismissed.reason ? `: ${dismissed.reason}` : "";
    return `Dismissed by ${dismissed.by || "someone not recorded"}${why}.`;
  }
  if (proposal.state === "merged")
    return "Merged: its commit is in the repository's current branch.";
  if (proposal.state === "refused")
    return "Refused by the runtime. Nothing was kept, so there is nothing to answer.";
  return `It is ${proposal.state}. There is nothing to answer.`;
}

function Answer({ data }: { readonly data: ProposalData }) {
  const open = data.proposal.state === "open";
  return (
    <Section title="Your answer" look="rows" action={open && READ_ONLY}>
      <Words>
        {open ? (
          <>
            <Text
              look="note"
              text="This page only reads. Choose an answer and run its command in a terminal on the runtime's machine."
            />
            <OpenAnswer data={data} />
          </>
        ) : (
          <Text text={answeredText(data)} />
        )}
      </Words>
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
    { label: "Model", value: session.model, note: `on ${session.adapter}` },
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
        before={
          <>
            <CaseStatus {...stateOf(proposal.state)} />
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
  return (
    <Stack gap="large">
      <PageHead back={back} title={titleOf(data.proposal)}>
        <Standing data={data} now={now().toISOString()} />
      </PageHead>
      <WithAside
        label="Your answer, and what the record says"
        aside={
          <>
            <Answer data={data} />
            <PairList pairs={factsOf(data)} />
          </>
        }
      >
        <Found data={data} />
        <Changes data={data} />
        <Signals data={data} factory={factory} />
        <Diff data={data} />
        <Bench data={data} />
      </WithAside>
    </Stack>
  );
}
