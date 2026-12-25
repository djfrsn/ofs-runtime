/** The page of all of it: what waits for the reader, what is done, and what could be proposed next. */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { CaseList, CasesDone } from "../../kit/case-list.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { AmountList, MeterList } from "../../kit/meter-list.tsx";
import { FactLine, PageHead } from "../../kit/page-head.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { useServices } from "../../shell/services.ts";
import { type ImprovementData, improvementQuery } from "./reads.ts";
import { NewLoopLink } from "./loop-link.tsx";
import { RunNow } from "./run-now.tsx";
import { type Hold, useStill } from "./still.ts";
import {
  caseRow,
  countedText,
  inFlight,
  judgesLeftOut,
  leftOut,
  meterOf,
  pluginsLeftOut,
  sessionsCost,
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

/** Rows of one card that are shown before the reader asks for all of them. */
const FIRST_PATTERNS = 5;
const FIRST_PROPOSALS = 10;

/** The first rows of a list, and the button that shows the rest. */
function useFirst<Row>(rows: readonly Row[], first: number, what: string) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, first);
  const more = shown.length < rows.length && (
    <Button look="link" onClick={() => setAll(true)}>
      Show all {rows.length} {what}
    </Button>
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

const changesNote = (waiting: number) => {
  if (waiting === 0) return "";
  return waiting === 1
    ? "1 change is shown when you move away"
    : `${waiting} changes are shown when you move away`;
};

/** What the page is about: the loop as the runtime has it. */
const ABOUT =
  "The runtime reads this factory's log for what repeats across its tasks. For a pattern you choose, one task proposes a change and waits for your answer. If you approve, a second task makes the change, and you review it like any other.";

interface Part {
  readonly loading: boolean;
  readonly data: ImprovementData;
}

/** What is so of the loop now, under what the page is about. */
const Standing = ({ loading, data }: Part) => (
  <FactLine
    icon="clock"
    facts={[
      <Tooltip key="schedule" text="Not built yet">
        <span aria-disabled="true" tabIndex={0}>
          Schedule: not built yet
        </span>
      </Tooltip>,
      "a person starts each proposal",
      loading ? "" : countedText(data),
    ]}
  />
);

const Settings = () => (
  <Tooltip text="Not built yet">
    <Button aria-disabled>
      <Icon name="settings" />
      Settings
      <span className="kit-spoken">: the thresholds of the loop</span>
    </Button>
  </Tooltip>
);

function ToReview(
  props: Part & { readonly hold: Hold; readonly waiting: number },
) {
  const { loading, data, hold } = props;
  const rows = useMemo(
    () =>
      data.proposals
        .filter(toReview)
        .map((row) => caseRow(row, data.factory.id)),
    [data],
  );
  const { shown, more } = useFirst(rows, FIRST_PROPOSALS, "to review");
  return (
    <Section
      title="To review"
      look="rows"
      beside={
        <>
          {!loading && <CountPill count={rows.length} label="to review" />}
          <span role="status" className="kit-spoken">
            {loading ? "" : changesNote(props.waiting)}
          </span>
        </>
      }
    >
      <Awaited loading={loading} label="Loading the proposals">
        <div {...hold}>
          <CaseList
            label="Proposals to review"
            rows={shown}
            now={data.now}
            empty={
              data.proposals.length === 0
                ? "No proposal has been started in this factory yet"
                : "Nothing to review"
            }
            more={more}
          />
        </div>
      </Awaited>
    </Section>
  );
}

/** The proposals an agent is at work on, and those whose task makes the change. */
function InFlight({ loading, data }: Part) {
  const rows = useMemo(
    () =>
      data.proposals
        .filter(inFlight)
        .map((row) => caseRow(row, data.factory.id)),
    [data],
  );
  const { shown, more } = useFirst(rows, FIRST_PROPOSALS, "in flight");
  return (
    <Section
      title="In flight"
      look="rows"
      beside={!loading && <CountPill count={rows.length} label="in flight" />}
    >
      <Awaited loading={loading} label="Loading what is in flight">
        <CaseList
          label="Proposals in flight"
          rows={shown}
          now={data.now}
          empty="No proposal is in flight"
          more={more}
        />
      </Awaited>
    </Section>
  );
}

function Done({ loading, data }: Part) {
  const rows = useMemo(
    () =>
      data.proposals
        .filter((row) => !toReview(row) && !inFlight(row))
        .map((row) => caseRow(row, data.factory.id)),
    [data],
  );
  const { shown, more } = useFirst(rows, FIRST_PROPOSALS, "that are done");
  return (
    <CasesDone
      title="Done"
      count={loading ? undefined : rows.length}
      beside="Merged, turned down and ended"
    >
      <CaseList
        label="Proposals that are done"
        rows={shown}
        now={data.now}
        empty="No proposal is done yet"
        more={more}
      />
    </CasesDone>
  );
}

/** What repeats in the log, each pattern with how far it is towards a proposal. */
function Next({ loading, data, hold }: Part & { readonly hold: Hold }) {
  const meters = useMemo(
    () => data.patterns.map((pattern) => meterOf(pattern, data.settings)),
    [data],
  );
  const { shown, more } = useFirst(meters, FIRST_PATTERNS, "patterns");
  const foot = [
    leftOut(data),
    judgesLeftOut(data),
    pluginsLeftOut(data),
    data.problem === undefined
      ? ""
      : `The factory's files cannot be read, so the runtime's defaults are shown: ${data.problem}`,
  ].filter((part) => part);
  return (
    <Section
      title="Next proposals"
      look="rows"
      under={<Text look="note" text={loading ? "" : data.candidateRule} />}
      foot={
        (more !== false || foot.length > 0) && (
          <Stack gap="small">
            {more !== false && <div>{more}</div>}
            <Text look="note" text={foot.join(" ")} />
          </Stack>
        )
      }
    >
      <Awaited loading={loading} label="Loading the patterns">
        <div {...hold}>
          <MeterList
            label="What repeats in this factory's log"
            meters={shown}
            empty="Nothing repeats in this factory's log yet"
          />
        </div>
      </Awaited>
    </Section>
  );
}

/** What the loop has spent, as far as anything says it: proposing what is listed. */
const Costs = ({ loading, data }: Part) => (
  <Section
    title="What the loop costs"
    look="rows"
    under={<Text look="note" text="Every proposal of this factory" />}
    foot={
      <Text
        look="note"
        text="Added up from what each proposal cost to make. The task that makes a change is not in it. A proposal that reported no cost makes the sum a lower bound."
      />
    }
  >
    <Awaited loading={loading} label="Loading the costs">
      <AmountList
        label="What the loop costs"
        amounts={[
          sessionsCost(data.proposals),
          { label: "Reading the log", value: "$0", note: "no model" },
          { label: "Benchmarks", value: undefined },
        ]}
      />
    </Awaited>
  </Section>
);

export function ListPage(props: {
  readonly factory: string;
  readonly title: string;
}) {
  const { ask } = useServices();
  const query = useQuery(improvementQuery(ask, props.factory));
  const { data: known, isError, dataUpdatedAt } = query;
  const loading = known === undefined;
  const all = known ?? PLACEHOLDER;
  const still = useStill(all.proposals);
  const stillPatterns = useStill(all.patterns);
  const data = useMemo(
    () => ({
      ...all,
      proposals: [...still.rows],
      patterns: [...stillPatterns.rows],
    }),
    [all, still.rows, stillPatterns.rows],
  );
  const part = { loading, data };
  const waiting = still.waiting + stillPatterns.waiting;
  const head = (
    <PageHead
      title={props.title}
      about={ABOUT}
      action={
        <>
          <Settings />
          <NewLoopLink factory={props.factory} />
          <RunNow data={known} />
        </>
      }
    >
      <Standing loading={loading} data={all} />
    </PageHead>
  );
  if (loading && isError)
    return (
      <Stack gap="large">
        {head}
        <Unavailable
          what="The server's answer about this factory's improvement cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      </Stack>
    );
  if (data.unreadable !== undefined)
    return (
      <Stack gap="large">
        {head}
        <Unavailable
          what="The state of this factory cannot be read, so there is no report."
          next={data.unreadable.message}
        />
      </Stack>
    );
  return (
    <Stack gap="large">
      {head}
      <Content
        state={
          isError
            ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
            : { kind: "ready" }
        }
      >
        <WithAside
          label="What comes next, and what it costs"
          aside={
            <>
              <Next {...part} hold={stillPatterns.hold} />
              <Costs {...part} />
            </>
          }
        >
          <ToReview {...part} hold={still.hold} waiting={waiting} />
          <InFlight {...part} />
          <Done {...part} />
        </WithAside>
      </Content>
    </Stack>
  );
}
