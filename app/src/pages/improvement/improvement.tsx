/**
 * Self-improvement of one factory, as the runtime has it today: the proposals a person has started,
 * those that wait for an answer first, and the patterns in the factory's log they are made from. It
 * reads and changes nothing. Where a person would act it shows the command, or a button that is off
 * until the control room can do it.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { Button, NotBuiltYet } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue } from "../../kit/key-value.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { RecordList } from "../../kit/record-list.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { readAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import {
  type ImprovementData,
  improvementQuery,
  type PatternData,
} from "./reads.ts";
import { PatternRecord, ProposalRecord } from "./record.tsx";
import { type Hold, useStill } from "./still.ts";
import {
  addressWith,
  countedText,
  leftOut,
  openedIn,
  patternRow,
  proposalRow,
  toReview,
} from "./words.ts";

/** Laid out and not shown while the real one loads, so that each part holds a place. */
const PLACEHOLDER: ImprovementData = {
  now: "",
  factory: { id: "factory", name: "Factory" },
  settings: { minSignals: 0, minTasks: 0 },
  candidateRule: "A pattern is a candidate",
  signals: 0,
  excluded: { used: 0, beforeSince: 0, otherTasks: 0 },
  patterns: [],
  proposals: [],
};

/** Patterns, and proposals of one group, shown before the reader asks for all of them. */
const FIRST_PATTERNS = 5;
const FIRST_PROPOSALS = 10;

/**
 * The first rows of a list, and the button that shows the rest. The row the address names is shown
 * also when it is past the first of them.
 */
function useFirst<Row extends { readonly id: string }>(
  rows: readonly Row[],
  first: number,
  named: string | undefined,
  what: string,
) {
  const [all, setAll] = useState(false);
  const at = rows.findIndex(({ id }) => id === named);
  const shown = all || at >= first ? rows : rows.slice(0, first);
  const more = shown.length < rows.length && (
    <div>
      <Button look="link" onClick={() => setAll(true)}>
        Show all {rows.length} {what}
      </Button>
    </div>
  );
  return { shown, more };
}

/** A part of the page that says what it waits for until there is data. */
const Awaited = (props: {
  readonly loading: boolean;
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <Content
    state={
      props.loading
        ? { kind: "loading", label: props.label }
        : { kind: "ready" }
    }
  >
    {props.children}
  </Content>
);

/** Where the reader is, and which record of this page the address says is open. */
function useOpened() {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const open = (key: "proposal" | "pattern", id: string | undefined) =>
    addresses.replace(addressWith(addresses.current(), key, id));
  return { ...openedIn(address), open };
}

const NO_PROPOSAL = "No proposal has been started in this factory yet";

const changesNote = (waiting: number) => {
  if (waiting === 0) return "";
  return waiting === 1
    ? "1 change is shown when you move away"
    : `${waiting} changes are shown when you move away`;
};

function Proposals(props: {
  readonly loading: boolean;
  readonly data: ImprovementData;
  readonly opened: ReturnType<typeof useOpened>;
}) {
  const { loading, data, opened } = props;
  const { rows, waiting, hold } = useStill(data.proposals);
  const review = useMemo(() => rows.filter(toReview), [rows]);
  const done = useMemo(() => rows.filter((row) => !toReview(row)), [rows]);
  const [chosen, setChosen] = useState("review");
  // A proposal the address names is shown, whichever group it is in and whichever was chosen.
  const named = rows.find(({ id }) => id === opened.proposal);
  const tab =
    named === undefined ? chosen : toReview(named) ? "review" : "done";
  const first = {
    review: useFirst(review, FIRST_PROPOSALS, opened.proposal, "to review"),
    done: useFirst(done, FIRST_PROPOSALS, opened.proposal, "that are done"),
  };
  const list = (of: keyof typeof first, label: string, empty: string) => (
    <Stack gap="small">
      <div {...hold}>
        <RecordList
          label={label}
          rows={first[of].shown.map(proposalRow)}
          now={data.now}
          empty={rows.length === 0 ? NO_PROPOSAL : empty}
          open={opened.proposal}
          onOpen={(id) => opened.open("proposal", id)}
          record={
            opened.proposal !== undefined && (
              <ProposalRecord factory={data.factory.id} id={opened.proposal} />
            )
          }
        />
      </div>
      {first[of].more}
    </Stack>
  );
  return (
    <Section
      title="Proposals"
      look="list"
      head="larger"
      beside={
        <>
          {!loading && <CountPill count={review.length} label="to review" />}
          <div role="status">
            <Facts look="note">{loading ? "" : changesNote(waiting)}</Facts>
          </div>
        </>
      }
      action={
        <>
          {rows.length > FIRST_PROPOSALS && (
            <NotBuiltYet text="Search" about="the proposals" />
          )}
          <Facts look="note">newest first</Facts>
        </>
      }
    >
      <Awaited loading={loading} label="Loading the proposals">
        <Tabs
          label="Proposals by what happens next"
          look="chips"
          value={tab}
          onChange={(next) => {
            setChosen(next);
            opened.open("proposal", undefined);
          }}
          items={[
            {
              value: "review",
              label: "To review",
              content: list(
                "review",
                "Proposals to review",
                "Nothing to review",
              ),
            },
            {
              value: "flight",
              label: "In flight",
              content: null,
              disabled: true,
              hint: "Not built yet",
            },
            {
              value: "done",
              label: "Done",
              content: list(
                "done",
                "Proposals that are merged, dismissed or refused",
                "No proposal has been merged, dismissed or refused yet",
              ),
            },
          ]}
        />
      </Awaited>
    </Section>
  );
}

function Patterns(props: {
  readonly loading: boolean;
  readonly data: ImprovementData;
  readonly opened: ReturnType<typeof useOpened>;
  readonly hold: Hold;
  /** How many patterns came or went and are not shown so yet. */
  readonly waiting: number;
}) {
  const { loading, data, opened, hold } = props;
  const { patterns } = data;
  const { shown, more } = useFirst(
    patterns,
    FIRST_PATTERNS,
    opened.pattern,
    "patterns",
  );
  const pattern = patterns.find(({ id }) => id === opened.pattern);
  const rule = [data.candidateRule, leftOut(data)].filter((part) => part);
  return (
    <Section
      title="Patterns"
      look="list"
      head="larger"
      beside={
        <>
          {!loading && <CountPill count={patterns.length} label="patterns" />}
          <div role="status">
            <Facts look="note">
              {loading ? "" : changesNote(props.waiting)}
            </Facts>
          </div>
        </>
      }
      action={<Facts look="note">{loading ? "" : countedText(data)}</Facts>}
      foot={<Text look="note" text={loading ? "" : rule.join(" ")} />}
      footLook="sentence"
    >
      <Awaited loading={loading} label="Loading the patterns">
        <Stack gap="small">
          <div {...hold}>
            <RecordList
              label="What repeats in this factory's log"
              rows={shown.map(patternRow)}
              now={data.now}
              empty="Nothing repeats in this factory's log yet"
              open={opened.pattern}
              onOpen={(id) => opened.open("pattern", id)}
              record={
                pattern !== undefined && (
                  <PatternRecord
                    pattern={pattern}
                    settings={data.settings}
                    onProposal={(id) => opened.open("proposal", id)}
                  />
                )
              }
            />
          </div>
          {more}
        </Stack>
      </Awaited>
    </Section>
  );
}

/** What the loop has spent is not summed anywhere yet: each proposal says its own cost. */
const Cost = () => (
  <Section
    title="Cost of the loop"
    look="list"
    head="larger"
    action={<NotBuiltYet text="Show cost" about="what the loop has spent" />}
    foot={
      <Text
        look="note"
        text="Not added up yet. Each proposal says in its record what its session cost."
      />
    }
    footLook="sentence"
  />
);

/** The settings as the factory's files hold them. They are changed there, never here. */
function Settings(props: {
  readonly loading: boolean;
  readonly data: ImprovementData;
}) {
  const { loading, data } = props;
  const { minSignals, minTasks } = data.settings;
  const problem =
    data.problem === undefined
      ? ""
      : `The factory's own files could not be read, so the runtime's defaults are shown: ${data.problem}`;
  return (
    <Section
      title="Settings"
      look="list"
      head="larger"
      action={<NotBuiltYet text="Open in editor" about="the factory's file" />}
      foot={
        <Text
          look="note"
          text={`Read from x-ofs.improve in the factory's file, and changed there. ${problem}`.trim()}
        />
      }
      footLook="sentence"
    >
      <Awaited loading={loading} label="Loading the settings">
        <KeyValue
          pairs={[
            {
              label: "minSignals",
              value: { type: "number", value: minSignals },
            },
            { label: "minTasks", value: { type: "number", value: minTasks } },
          ]}
        />
      </Awaited>
    </Section>
  );
}

/** The line under the page's title. */
export const about =
  "What repeats in this factory's log, and the changes proposed from it.";

const runNow = (
  <>
    <Icon name="play" />
    Run now
  </>
);

/**
 * What stands beside the page's title: the command that starts a proposal from the first candidate
 * nobody has proposed on. Without one there is nothing to start, and the button says so.
 */
export function Action() {
  const { ask, addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const place = readAddress(address);
  const factory = place.kind === "page" ? place.factory : "";
  const { data } = useQuery(improvementQuery(ask, factory));
  const first = data?.patterns.find((one) => one.proposeCommand !== undefined);
  return (
    <Row>
      <Tooltip text="Not built yet">
        <Button size="medium" aria-disabled>
          Configure
          <span className="kit-spoken">: the thresholds of the loop</span>
        </Button>
      </Tooltip>
      <RunNow first={first} />
    </Row>
  );
}

function RunNow({ first }: { readonly first: PatternData | undefined }) {
  if (first?.proposeCommand === undefined)
    return (
      <Tooltip text="No pattern is a candidate without a proposal">
        <Button look="primary" size="medium" aria-disabled>
          {runNow}
        </Button>
      </Tooltip>
    );
  return (
    <Popover
      title="Run now"
      trigger={
        <Button look="primary" size="medium">
          {runNow}
        </Button>
      }
    >
      <Text
        text={`One agent session proposes a change for the first candidate: ${first.label}. Only a person starts it, and it spends allowance. In your terminal:`}
      />
      <Command command={first.proposeCommand} />
    </Popover>
  );
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const query = useQuery(improvementQuery(ask, factory));
  const { data: known, isError, dataUpdatedAt } = query;
  const opened = useOpened();
  const loading = known === undefined;
  const data = known ?? PLACEHOLDER;
  const patterns = useStill(data.patterns);
  if (loading && isError)
    return (
      <Unavailable
        what="The server's answer about this factory's improvement cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
      />
    );
  if (data.unreadable !== undefined)
    return (
      <Unavailable
        what="The state of this factory cannot be read, so there is no report."
        next={data.unreadable.message}
      />
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Stack>
        <Proposals loading={loading} data={data} opened={opened} />
        <Patterns
          loading={loading}
          data={{ ...data, patterns: [...patterns.rows] }}
          opened={opened}
          hold={patterns.hold}
          waiting={patterns.waiting}
        />
        <Cost />
        <Settings loading={loading} data={data} />
      </Stack>
    </Content>
  );
}
