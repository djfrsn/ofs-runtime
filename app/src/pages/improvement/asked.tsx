/**
 * One proposal that is a task (docs/improve.md): what the agent found, the request it made or what
 * it asks a person to do on this machine, the tasks that show the problem, the task that makes the
 * change once a person approved it, and beside those the answer and the history.
 */
import { useQuery } from "@tanstack/react-query";
import { startWord } from "../../data/start.ts";
import { titledOf } from "../../data/title.ts";
import { ButtonLink } from "../../kit/button.tsx";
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
import { stageName } from "../../kit/stage-words.ts";
import { type ShownStart, StartName } from "../../kit/start-mark.tsx";
import { Text } from "../../kit/text.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { pageAddress, taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { AskedAnswer } from "./asked-answer.tsx";
import { AskedHistory } from "./asked-history.tsx";
import { eventAddress } from "./evidence.tsx";
import { type AskedData, askedQuery } from "./reads.ts";
import { evidenceText, kindOf, many, stateOf, titleOf } from "./words.ts";

function Found({ data }: { readonly data: AskedData }) {
  const finding = data.versions.at(-1)?.finding ?? "";
  return (
    <Section title="What it found" look="rows">
      <Words>
        {finding.trim() === "" ? (
          <Text
            look="note"
            text={
              data.proposal.state === "ended"
                ? "Its task ended before it proposed anything."
                : "The agent still reads the tasks below. What it finds is shown here."
            }
          />
        ) : (
          <Text text={finding} />
        )}
      </Words>
    </Section>
  );
}

/** What it asks for: of a task, or of a person at this machine. */
function Request({ data }: { readonly data: AskedData }) {
  const { approved, factory } = data;
  const last = data.versions.at(-1);
  if (last?.request === undefined) return null;
  if (last.kind === "machine")
    return (
      <Section title="What to do" look="rows">
        <Words>
          <Stack gap="snug">
            <Text
              look="note"
              text="Only you can do this. It changes this machine, so the factory cannot check that it is done."
            />
            <Command command={last.request} />
          </Stack>
        </Words>
      </Section>
    );
  const under =
    approved === undefined
      ? `For a task in ${factory.name}. The task writes the change, and you review it there before anything merges.`
      : `What you approved. The task started with it as its request${approved.changed ? ", which you had changed" : ""}.`;
  return (
    <Section
      title="Request"
      look="rows"
      under={<Text look="note" text={under} />}
    >
      <Words>
        <Text text={approved?.request ?? last.request} />
      </Words>
      {approved?.changed === true && (
        <Words>
          <Text look="note" text="As the agent proposed it:" />
          <Text text={last.request} />
        </Words>
      )}
    </Section>
  );
}

/** The task that makes the change. */
function ItsTask({ data }: { readonly data: AskedData }) {
  const { change, factory } = data;
  if (change === undefined) return null;
  const { id, title, stage, createdAt, gateId } = change;
  return (
    <Section title="Its task" look="rows">
      <EntryList
        label="The task that makes the change"
        empty=""
        entries={[
          {
            id,
            title,
            of: titledOf(change),
            to: taskAddress(factory.id, id),
            end: timeText(createdAt),
            facts: [
              { text: id },
              ...(stage === undefined
                ? []
                : [{ text: `stage ${stageName(stage)}`, known: stage }]),
            ],
            lines: [
              {
                text:
                  gateId === undefined
                    ? "You review its change at its gates, like any task."
                    : "It waits for your answer at a gate. Open it to review its change.",
              },
            ],
          },
        ]}
      />
    </Section>
  );
}

function Problems({ data }: { readonly data: AskedData }) {
  const { cases, factory, versions, proposal, hiddenSignals } = data;
  if (cases.length === 0 && hiddenSignals === 0) return null;
  // Only once something was found does a case show it or not.
  const found = versions.length > 0;
  const entryOf = ({
    eventId,
    taskId,
    what,
    shows,
    ...called
  }: AskedData["cases"][number]): Entry => ({
    id: eventId,
    title: called.title ?? `Task ${taskId}`,
    // Nothing is known of a task the factory's state no longer has but its id.
    of:
      called.title === undefined
        ? undefined
        : titledOf({ ...called, id: taskId }),
    to: eventAddress(factory.id, { eventId, taskId }),
    facts: found && !shows ? [{ text: "does not show the finding" }] : [],
    lines: [{ text: what }],
  });
  const more = (proposal.evidence?.signals ?? 0) - cases.length - hiddenSignals;
  const foot = [
    more > 0 ? `And ${more} more it was not given.` : "",
    hiddenSignals > 0
      ? `${many(hiddenSignals, "signal")} hidden: grades of a scorer that is not validated.`
      : "",
  ].filter((part) => part !== "");
  return (
    <Section
      title="Tasks with this problem"
      look="rows"
      beside={<CountPill count={cases.length} label="problems" />}
      under={
        <Text
          look="note"
          text="What the agent was given. Open one to see it."
        />
      }
      {...(foot.length > 0 && {
        foot: <Text look="note" text={foot.join(" ")} />,
      })}
    >
      <EntryList
        label="The problems the proposal is made from"
        empty={hiddenSignals > 0 ? "None of its signals is shown" : ""}
        entries={cases.map(entryOf)}
      />
    </Section>
  );
}

function factsOf({ proposal, task, versions }: AskedData): PairRow[] {
  return [
    { label: "Proposal", value: proposal.id, mono: true },
    { label: "Pattern", value: proposal.pattern.id, mono: true },
    ...(task.stage === undefined
      ? []
      : [{ label: "Agent stage", value: stageName(task.stage) }]),
    { label: "Versions", value: String(versions.length) },
    { label: "Started", value: timeText(proposal.createdAt) },
    { label: "Cost", value: proposal.cost },
  ];
}

const StartedFact = (props: { readonly start: ShownStart }) => (
  <>
    started by <StartName start={props.start} />
  </>
);

function Standing(props: { readonly data: AskedData; readonly now: string }) {
  const { proposal, startedBy } = props.data;
  const start = startWord(startedBy);
  const { evidence } = proposal;
  return (
    <>
      <FactLine
        icon="clock"
        parted
        before={
          <>
            <CaseStatus {...stateOf(proposal)} />
            <KindBadge kind={kindOf(proposal)} />
          </>
        }
        facts={[
          start && <StartedFact key="by" start={start} />,
          <Ago key="at" at={proposal.createdAt} now={props.now} />,
        ]}
      />
      <FactLine
        facts={[
          evidence === undefined
            ? ""
            : evidenceText(evidence.signals, evidence.tasks),
          props.data.problem,
        ]}
      />
    </>
  );
}

export function AskedPage(props: {
  readonly factory: string;
  readonly id: string;
  /** The name of the page it is a place of. */
  readonly back: string;
}) {
  const { factory, id } = props;
  const { ask, now } = useServices();
  const { data, isError } = useQuery(askedQuery(ask, factory, id));
  const back = { text: props.back, to: pageAddress(factory, "improvement") };
  if (data === undefined)
    return (
      <Stack gap="large">
        <PageHead back={back} title={`Proposal ${id}`} />
        {isError ? (
          <ErrorNotice
            what="This proposal cannot be read."
            next="The address may have a mistake in it. The command prints the proposals there are."
            action={<Command command="ofs improve list" />}
          />
        ) : (
          <div role="status">
            <LoadingWord label="Loading the proposal" />
          </div>
        )}
      </Stack>
    );
  const time = now().toISOString();
  return (
    <Stack gap="large">
      <PageHead
        back={back}
        title={titleOf(data.proposal)}
        action={
          <ButtonLink
            to={{ kind: "inside", path: taskAddress(factory, id) }}
            text="Open the task that proposes"
          />
        }
      >
        <Standing data={data} now={time} />
      </PageHead>
      <WithAside
        label="Your answer, and what is on record"
        aside={
          <>
            <AskedAnswer data={data} />
            <AskedHistory data={data} now={time} />
            <PairList pairs={factsOf(data)} />
          </>
        }
      >
        <ItsTask data={data} />
        <Found data={data} />
        <Request data={data} />
        <Problems data={data} />
      </WithAside>
    </Stack>
  );
}
