/**
 * What stands under an open row: a proposal as its record holds it, with the commands a person
 * answers it by, and a pattern with the command that starts a proposal from it. Nothing here acts.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Button, NotBuiltYet } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { ErrorNotice, LoadingWord } from "../../kit/data-state.tsx";
import { KeyValue, type Pair } from "../../kit/key-value.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Progress } from "../../kit/progress.tsx";
import { Heading, Text } from "../../kit/text.tsx";
import type { Value } from "../../kit/value.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import {
  type ImprovementData,
  type PatternData,
  type ProposalData,
  proposalQuery,
} from "./reads.ts";
import { nameOf, namesPath, recordsCommand } from "./words.ts";

const text = (value: string): Value => ({ type: "text", text: value });

/** A part of a record, under its name. Without anything in it there is no part. */
const Part = (props: {
  readonly title: string;
  readonly children: ReactNode;
}) => (
  <Stack gap="small">
    <Heading level={3} look="overline" text={props.title} />
    {props.children}
  </Stack>
);

/** Who started it, as the record says: a person at a terminal, or something that is not one. */
function startedBy(data: ProposalData): string {
  const { by, channel, interactive } = data;
  const who = by || "not recorded";
  if (channel === "") return who;
  return interactive
    ? `${who}, typed at a terminal (${channel})`
    : `${who}, through ${channel}, not at a terminal`;
}

function whereOf({ proposal }: ProposalData): Pair[] {
  const { where } = proposal;
  if (where.kind === "patch")
    return [{ label: "Patch file", value: text(nameOf(where.file)) }];
  if (where.kind === "none")
    return [
      {
        label: "Kept",
        value: text("Nothing: the runtime removed the branch and the worktree"),
      },
    ];
  const kept = where.commit === undefined ? " (removed: no turn was kept)" : "";
  return [
    { label: "Branch", value: text(`${where.branch}${kept}`) },
    { label: "Repository", value: text(nameOf(where.repository)) },
  ];
}

function factsOf(data: ProposalData): Pair[] {
  const { proposal, session, dismissed } = data;
  const turns = session.maxTurns === 1 ? "turn" : "turns";
  const pairs: Pair[] = [
    { label: "Proposal", value: text(proposal.id) },
    {
      label: "Pattern",
      value: text(`${proposal.pattern.id} ${proposal.pattern.label}`.trim()),
    },
    ...whereOf(data),
    { label: "Cost", value: text(proposal.cost) },
    {
      label: "Started",
      value: { type: "time", at: proposal.createdAt || null },
    },
    { label: "Started by", value: text(startedBy(data)) },
    {
      label: "Session",
      value: text(
        `${session.worker} · ${session.adapter} · ${session.model} · at most ${session.maxTurns} ${turns}`,
      ),
    },
  ];
  if (dismissed !== undefined)
    pairs.push({
      label: "Dismissed",
      value: text(
        [`by ${dismissed.by || "not recorded"}`, dismissed.reason]
          .filter((part) => part)
          .join(": "),
      ),
    });
  return pairs;
}

const Refusals = ({ data }: { readonly data: ProposalData }) =>
  data.refusals.length > 0 && (
    <Part title="What the check refused">
      {data.refusals.map(({ turn, rule, message }) => (
        <Text
          key={`${turn} ${rule} ${message}`}
          text={`Turn ${turn} · ${rule}: ${message}`}
        />
      ))}
    </Part>
  );

const Changes = ({ data }: { readonly data: ProposalData }) =>
  data.changes.length > 0 && (
    <Part title="Changes">
      {data.changes.map(({ file, why, prevents }) => (
        <Stack key={`${file} ${why}`} gap="none">
          <Text kind="code" text={file} />
          <Text text={why} />
          {prevents !== "" && (
            <Text look="note" text={`Should prevent: ${prevents}`} />
          )}
        </Stack>
      ))}
    </Part>
  );

function Diff({ data }: { readonly data: ProposalData }) {
  const { diff, diffCommand, diffIn } = data;
  if (diff !== undefined)
    return (
      <Part title="Diff">
        <Text kind="code" text={diff} />
      </Part>
    );
  if (diffCommand === undefined) return null;
  // A patch is read by its place on the machine, which the page does not show.
  if (namesPath(diffCommand))
    return (
      <Part title="Diff">
        <Text text="The record holds no diff. The change is a patch file in a folder of the machine the runtime is on, which this page does not show. The record says where; print it in your terminal:" />
        <Command command={recordsCommand(data.factory.name)} />
      </Part>
    );
  return (
    <Part title="Diff">
      <Text
        text={
          diffIn === undefined
            ? "The record holds no diff. Read it in your terminal:"
            : "The record holds no diff. Read it in your terminal, in the repository's folder:"
        }
      />
      <Command command={diffCommand} />
    </Part>
  );
}

/** The events behind the proposal's pattern, each a link into the timeline of its task. */
function Signals(props: {
  readonly data: ProposalData;
  readonly factory: string;
}) {
  const { events } = props.data;
  if (events.length === 0) return null;
  const pairs = events.map(({ eventId, taskId }): Pair => {
    const to = taskAddress(props.factory, taskId, eventId);
    return {
      label: eventId,
      value:
        taskId === ""
          ? text("its task is not recorded")
          : { type: "link", text: taskId, to: { kind: "inside", path: to } },
    };
  });
  return (
    <Part title="Signals behind it">
      <KeyValue pairs={pairs} />
    </Part>
  );
}

function Bench({ data }: { readonly data: ProposalData }) {
  const { note } = data.bench;
  const commands = data.bench.commands.filter((one) => !namesPath(one));
  const left = data.bench.commands.length - commands.length;
  if (data.bench.commands.length === 0 && note === undefined) return null;
  return (
    <Part title="Compare on the benchmark">
      {commands.length > 0 && (
        <Text text="These run agents and spend allowance, so they are yours to start:" />
      )}
      {commands.map((command) => (
        <Command key={command} command={command} />
      ))}
      {left > 0 && (
        <>
          <Text
            text={`The record holds ${left === 1 ? "1 command" : `${left} commands`} for running the benchmark on the factory as it is and as proposed. They run agents and spend allowance, so they are yours to start, and they name folders of the machine the runtime is on, which this page does not show. Print the record in your terminal:`}
          />
          <Command command={recordsCommand(data.factory.name)} />
        </>
      )}
      {note !== undefined && <Text look="note" text={note} />}
    </Part>
  );
}

/** The answer to an open proposal: the one the runtime has today as its command, the others off. */
function Answer({ data }: { readonly data: ProposalData }) {
  const { dismissCommand, proposal } = data;
  if (dismissCommand === undefined) return null;
  return (
    <Part title="Your answer">
      <Text text="The runtime merges nothing. To take the change, read the diff, test it if you want, and merge its branch with git. To turn it down, dismiss it in your terminal:" />
      <Command command={dismissCommand} />
      <Row gap="small">
        <NotBuiltYet text="Approve" about={proposal.id} />
        <NotBuiltYet text="Send back" about={proposal.id} />
      </Row>
      <Text
        look="note"
        text="Only a person answers a proposal; an agent's answer is refused."
      />
    </Part>
  );
}

export function ProposalRecord(props: {
  readonly factory: string;
  readonly id: string;
}) {
  const { factory, id } = props;
  const { ask } = useServices();
  const { data, isError } = useQuery(proposalQuery(ask, factory, id));
  if (data === undefined && isError)
    return (
      <ErrorNotice
        what="The record of this proposal cannot be read."
        next="It may have been removed, or the server has stopped. Its commands are also in your terminal:"
        action={<Command command="ofs improve list" />}
      />
    );
  if (data === undefined)
    return (
      <div role="status">
        <LoadingWord label="Loading the proposal" />
      </div>
    );
  return (
    <Stack>
      <Text text={data.summary} />
      <KeyValue pairs={factsOf(data)} />
      <Refusals data={data} />
      <Changes data={data} />
      <Diff data={data} />
      <Signals data={data} factory={factory} />
      <Bench data={data} />
      <Answer data={data} />
    </Stack>
  );
}

function patternFacts(pattern: PatternData): Pair[] {
  const pairs: Pair[] = [
    { label: "Pattern", value: text(pattern.id) },
    { label: "Kind", value: text(pattern.kind) },
    { label: "Signals", value: { type: "number", value: pattern.signals } },
    { label: "Tasks", value: { type: "number", value: pattern.tasks } },
  ];
  if (pattern.stage !== undefined)
    pairs.push({ label: "Stage", value: text(pattern.stage) });
  if (pattern.worker !== undefined)
    pairs.push({ label: "Worker", value: text(pattern.worker) });
  pairs.push(
    { label: "First seen", value: { type: "time", at: pattern.firstAt } },
    { label: "Last seen", value: { type: "time", at: pattern.lastAt } },
  );
  return pairs;
}

export function PatternRecord(props: {
  readonly pattern: PatternData;
  readonly settings: ImprovementData["settings"];
  /** Opens a proposal that was made from it. */
  readonly onProposal: (id: string) => void;
}) {
  const { pattern, settings, onProposal } = props;
  const { rollup, openProposals, proposeCommand } = pattern;
  return (
    <Stack>
      {(pattern.signals < settings.minSignals ||
        pattern.tasks < settings.minTasks) && (
        <Stack gap="small">
          <Progress
            label="Signals, of those a candidate needs"
            done={pattern.signals}
            total={settings.minSignals}
          />
          <Progress
            label="Tasks they are of, of those a candidate needs"
            done={pattern.tasks}
            total={settings.minTasks}
          />
        </Stack>
      )}
      <KeyValue pairs={patternFacts(pattern)} />
      {rollup !== undefined && (
        <Part title={`The largest of its ${rollup.members} patterns`}>
          <KeyValue
            pairs={rollup.top.map(({ id, label, count }) => ({
              label: id,
              value: text(`${label} (${count})`),
            }))}
          />
        </Part>
      )}
      {openProposals.length > 0 && (
        <Part title="Proposals made from it">
          <Row gap="small">
            {openProposals.map((id) => (
              <Button key={id} look="link" onClick={() => onProposal(id)}>
                {id}
              </Button>
            ))}
          </Row>
        </Part>
      )}
      {proposeCommand !== undefined && (
        <Part title="Propose a change">
          <Text text="One agent session proposes a change to the factory's files. Only a person starts it, and it spends allowance. In your terminal:" />
          <Command command={proposeCommand} />
        </Part>
      )}
    </Stack>
  );
}
