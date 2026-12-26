/**
 * Planning a run of a suite, at `/<factory>/benchmarks/<suite>/new`, as the design's board
 * `BenchNew` has it: its name and the commit it is of, the suite's tasks and configurations to take
 * or leave, the trials of each, what the plan comes to, and the button that queues it. The runtime
 * checks the plan when it is queued: what it refuses is said at the button, and the form stays.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useMayBench, useStartBench } from "./bench-acts.ts";
import {
  LEAST_TASKS,
  LEAST_TRIALS,
  whyLeftOut,
} from "../../../../src/measure/comparison.ts";
import { overviewQuery } from "../../data/reads.ts";
import { Button } from "../../kit/button.tsx";
import { Section, Words } from "../../kit/card.tsx";
import { OptionCards } from "../../kit/choice.tsx";
import { Command } from "../../kit/command.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { TextField } from "../../kit/field.tsx";
import { Grid, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import {
  Estimate,
  PlanActs,
  PlanFoot,
  PlanRows,
  Stepper,
} from "../../kit/run-plan.tsx";
import { Select } from "../../kit/select.tsx";
import { Text } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { placeOf, useGo, useNarrow } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import { type BenchSourceData, benchSourceQuery } from "./bench-reads.ts";
import {
  aboutTime,
  type Asked,
  commandOf,
  costWords,
  type Estimated,
  estimateOf,
  estimateQuery,
  noteWords,
  pastWords,
  type Plan,
} from "./estimate.ts";
import type { SuiteData } from "./reads.ts";
import { Refused } from "./refused.tsx";

const ABOUT =
  "Pick the tasks, configurations and trials. A benchmark runs in clean worktrees, on this machine.";

/** The most trials of a task under a configuration the form plans. */
const MOST_TRIALS = 20;

/** The tasks that are listed before the rest is asked for. */
const FIRST_TASKS = 8;

type TaskData = SuiteData["tasks"][number];

const refWords = (refs: TaskData["refs"]) =>
  refs
    .map(({ repository, commit }) => `${repository} @ ${commit.slice(0, 7)}`)
    .join(", ");

const authorWords = ({ author }: TaskData) =>
  author === undefined
    ? undefined
    : `Original by ${author.kind === "person" ? "a person" : author.model}`;

const toggled = (chosen: ReadonlySet<string>, value: string) => {
  const next = new Set(chosen);
  if (!next.delete(value)) next.add(value);
  return next;
};

/**
 * `2 of 6 chosen`, and a control that takes all or none. `open` are those that may be taken now: one
 * that was taken and may be no longer is not in the plan, and is back when it may be again.
 */
function useChosen(all: readonly string[], open: readonly string[] = all) {
  const [taken, setTaken] = useState<ReadonlySet<string>>(() => new Set(all));
  const list = open.filter((one) => taken.has(one));
  const every = list.length === open.length;
  return {
    chosen: new Set(list),
    toggle: (value: string) => setTaken(toggled(taken, value)),
    words: `${list.length} of ${all.length} chosen`,
    all: open.length > 0 && (
      <Button
        look="link"
        onClick={() => setTaken(new Set(every && list.length > 0 ? [] : all))}
      >
        {every ? "Clear" : "Select all"}
      </Button>
    ),
    /** In the order of the suite, which is the order they run in. */
    list,
  };
}

type Chosen = ReturnType<typeof useChosen>;

/** The time on the clock, when each place of this machine runs a trial; the agents' time without that. */
function timeLine({ durationMs, trials }: Estimated, places?: number) {
  const beside = places === undefined ? 1 : Math.min(places, trials);
  return {
    label: beside > 1 ? `Run time, ${beside} side by side` : "Agent time",
    ...(beside > 1 && { detail: "When no real task takes a place" }),
    value: durationMs === null ? "Not known" : aboutTime(durationMs / beside),
  };
}

function PlanEstimate(props: {
  readonly factory: string;
  readonly suite: string;
  readonly plan: Plan;
}) {
  const { factory, suite, plan } = props;
  const { ask } = useServices();
  const earlier = useQuery(estimateQuery(ask, factory, suite));
  const places = useQuery(overviewQuery(ask)).data?.machine.limit;
  const estimated = estimateOf(plan, earlier.data);
  return (
    <Estimate
      title="Estimate"
      figure={{
        value: costWords(estimated),
        from:
          estimated.costUsd === null
            ? "No earlier trial of this plan reported a cost"
            : "From what these configurations cost before",
      }}
      lines={[
        ...estimated.configurations.map((one) => ({
          label: one.name,
          mono: true,
          detail: pastWords(one),
          value: one.costUsd === null ? "Not known" : costWords(one),
        })),
        { label: "Trials", value: String(estimated.trials) },
        timeLine(estimated, places),
      ]}
      note={
        earlier.data !== undefined
          ? noteWords(estimated, earlier.data.runs)
          : earlier.isError
            ? "What earlier trials took could not be read."
            : "Reading what earlier trials took."
      }
    />
  );
}

/** `Goes ahead of 3 waiting tasks.`; without a number from a server that gives none. */
const aheadWords = (queued: number | undefined) =>
  queued === undefined
    ? "the tasks that wait"
    : `${queued} waiting ${queued === 1 ? "task" : "tasks"}`;

/** How the run is queued, and what queues it; for who may not, why, and the command for a person. */
function Queueing(props: {
  readonly factory: string;
  readonly suite: SuiteData;
  readonly plan: Plan;
  readonly asked: Asked;
}) {
  const { factory, suite, plan, asked } = props;
  const { ask } = useServices();
  const go = useGo();
  const may = useMayBench();
  const [now, setNow] = useState(false);
  const queued = useQuery(overviewQuery(ask)).data?.queued;
  const { sending, refused, start } = useStartBench((run) =>
    go(factory, "benchmarks", suite.slug, run),
  );
  const nothing = plan.tasks.length === 0 || plan.configurations.length === 0;
  const back = placeOf(factory, "benchmarks", suite.slug);
  const out = <Link text="Cancel" to={{ kind: "inside", path: back }} small />;
  if (may?.why !== undefined)
    return (
      <PlanActs out={out}>
        <Text text={may.why} />
        {!nothing && (
          <Command
            command={commandOf(
              factory,
              suite.slug,
              plan,
              {
                tasks: suite.tasks.length,
                configurations: suite.configurations.length,
              },
              asked,
            )}
          />
        )}
      </PlanActs>
    );
  return (
    <PlanActs out={out}>
      <OptionCards
        legend="When it runs"
        value={now ? "now" : "queue"}
        onChange={(value) => setNow(value === "now")}
        options={[
          {
            value: "queue",
            label: "Queue",
            detail: "Uses only the places no real task needs.",
          },
          {
            value: "now",
            label: "Run now",
            detail: `Goes ahead of ${aheadWords(queued)}. Running tasks are left alone.`,
          },
        ]}
      />
      <Button
        look="primary"
        loading={sending}
        loadingLabel="Queueing"
        disabled={nothing || may === undefined}
        onClick={() =>
          start({
            factory,
            suite: suite.slug,
            ...asked,
            configurations: [...plan.configurations],
            tasks: [...plan.tasks],
            trials: plan.trials,
            now,
          })
        }
      >
        Queue benchmark run
      </Button>
      <Refused what="Not queued" refused={refused} />
    </PlanActs>
  );
}

function Tasks(props: {
  readonly suite: SuiteData;
  readonly tasks: Chosen;
  /** Why each task that cannot be taken is left out. */
  readonly left: ReadonlyMap<string, string>;
}) {
  const { suite, tasks, left } = props;
  const [all, showAll] = useState(false);
  const shown = all ? suite.tasks : suite.tasks.slice(0, FIRST_TASKS);
  const rest = suite.tasks.length - shown.length;
  return (
    <Section
      title="Tasks"
      look="rows"
      beside={tasks.words}
      under={
        left.size > 0
          ? `${left.size} did not pass every check and cannot be chosen`
          : suite.tasks.every(({ state }) => state !== undefined) &&
            "All passed five checks"
      }
      action={tasks.all}
    >
      <PlanRows
        items={shown.map((task) => ({
          value: task.slug,
          label: task.title,
          detail: authorWords(task),
          end: refWords(task.refs),
          off: left.get(task.slug),
        }))}
        chosen={tasks.chosen}
        onToggle={tasks.toggle}
      />
      {(rest > 0 || tasks.list.length < LEAST_TASKS) && (
        <PlanFoot>
          <Stack gap="small">
            {rest > 0 && (
              <div>
                <Button look="link" onClick={() => showAll(true)}>
                  Show {rest} more
                </Button>
              </div>
            )}
            {tasks.list.length < LEAST_TASKS && (
              <Text
                look="note"
                text={`A comparison has at least ${LEAST_TASKS} tasks: with fewer it cannot tell a better configuration from chance.`}
              />
            )}
          </Stack>
        </PlanFoot>
      )}
    </Section>
  );
}

const Configurations = (props: {
  readonly suite: SuiteData;
  readonly configurations: Chosen;
}) => (
  <Section
    title="Configurations"
    look="rows"
    beside={props.configurations.words}
    under="Every configuration runs the same task at the same time"
    action={props.configurations.all}
  >
    <PlanRows
      items={props.suite.configurations.map((one) => ({
        value: one.name,
        label: one.name,
        detail: one.overrides === "" ? "The factory as it is" : one.overrides,
      }))}
      chosen={props.configurations.chosen}
      onToggle={props.configurations.toggle}
    />
  </Section>
);

/** The value of the choice that names no branch: a run is then of the commit the factory is at. */
const PRESENT = "";

const at = (branch: string, commit: string | undefined) =>
  commit === undefined ? branch : `${branch} @ ${commit.slice(0, 7)}`;

function commitOptions(source: BenchSourceData | null | undefined) {
  const { present, branches = [] } = source ?? {};
  return [
    {
      value: PRESENT,
      label: `${at(present?.branch ?? "The factory", present?.commit)} (current)`,
    },
    ...branches
      .filter(
        ({ name, commit }) =>
          name !== present?.branch || commit !== present.commit,
      )
      .map(({ name, commit }) => ({ value: name, label: at(name, commit) })),
  ];
}

function TheRun(props: {
  readonly factory: string;
  readonly suite: SuiteData;
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly branch: string;
  readonly onBranch: (branch: string) => void;
}) {
  const { ask } = useServices();
  const { data } = useQuery(benchSourceQuery(ask, props.factory));
  const more = data?.more ?? 0;
  return (
    <Section title="The run" name="Run name and factory commit" look="thing">
      <Grid columns={useNarrow() ? 1 : 2}>
        <TextField
          label="Run name"
          value={props.name}
          placeholder={props.suite.name}
          onChange={(event) => props.onName(event.currentTarget.value)}
          hint="Without one it has the name of the suite."
        />
        <Select
          label="Factory commit"
          options={commitOptions(data)}
          value={props.branch}
          onChange={props.onBranch}
          hint={
            props.branch !== PRESENT
              ? "The tasks and configurations below are those of the present files. The plan is checked against the branch when it is queued."
              : more === 0
                ? "The run reads the factory and its suite as they are there."
                : `${more} more branches are not listed: ofs bench takes any with --branch.`
          }
          error={props.branch === PRESENT ? data?.present.problem : undefined}
        />
      </Grid>
    </Section>
  );
}

/** Why a comparison of these configurations leaves a task out, by the task. */
const leftOut = (suite: SuiteData, compared: readonly string[]) =>
  new Map(
    suite.tasks.flatMap(({ slug, state }) => {
      // A server that does not say how a task stands: the runtime decides when the run is queued.
      const why = state && whyLeftOut(state, compared);
      return why === undefined ? [] : [[slug, why] as const];
    }),
  );

function Planned(props: {
  readonly factory: string;
  readonly suite: SuiteData;
}) {
  const { factory, suite } = props;
  const configurations = useChosen(
    suite.configurations.map(({ name }) => name),
  );
  const left = leftOut(suite, configurations.list);
  const slugs = suite.tasks.map(({ slug }) => slug);
  const tasks = useChosen(
    slugs,
    slugs.filter((slug) => !left.has(slug)),
  );
  const [trials, setTrials] = useState(LEAST_TRIALS);
  const [name, setName] = useState("");
  const [branch, setBranch] = useState(PRESENT);
  const plan = {
    tasks: tasks.list,
    configurations: configurations.list,
    trials,
  };
  const asked = {
    ...(name.trim() !== "" && { name: name.trim() }),
    ...(branch !== PRESENT && { branch }),
  };
  const judge =
    suite.judgeModel === undefined
      ? "the built-in correctness judge"
      : `the built-in correctness judge (${suite.judgeModel})`;
  return (
    <WithAside
      label="What the plan comes to"
      aside={
        <>
          <PlanEstimate factory={factory} suite={suite.slug} plan={plan} />
          <Queueing factory={factory} suite={suite} plan={plan} asked={asked} />
        </>
      }
    >
      <TheRun
        factory={factory}
        suite={suite}
        name={name}
        onName={setName}
        branch={branch}
        onBranch={setBranch}
      />
      <Tasks suite={suite} tasks={tasks} left={left} />
      <Configurations suite={suite} configurations={configurations} />
      <Section title="Scorers" look="rows">
        <Words>
          <Text
            models
            text={`A trial is decided by its task's own checks and read by ${judge}, which is not validated: its grades are not shown. The factory's scorers grade tasks, not trials.`}
          />
        </Words>
      </Section>
      <Section
        title="Trials per task"
        look="thing"
        under={`At least ${LEAST_TRIALS}. Each trial is a run of its own.`}
        action={
          <Stepper
            label="Trials per task"
            value={trials}
            min={LEAST_TRIALS}
            max={MOST_TRIALS}
            onChange={setTrials}
          />
        }
      />
    </WithAside>
  );
}

export function NewRun(props: {
  readonly factory: string;
  /** The suite of the address, as the factory declares it; undefined for one it does not. */
  readonly suite: SuiteData | undefined;
  readonly asked: string;
}) {
  const { factory, suite, asked } = props;
  const back = placeOf(factory, "benchmarks", asked);
  return (
    <Stack gap="large">
      <ThingHead
        back={{ text: suite?.name ?? asked, to: back }}
        title="New benchmark run"
        about={ABOUT}
      />
      {suite === undefined ? (
        <Empty
          what={`This factory declares no suite ${asked}, so there is nothing to plan.`}
          next="A suite is a folder of the factory, benchmarks/<name>/, with a suite.yaml and its tasks."
          action={<Command command="ofs bench <suite>" />}
        />
      ) : (
        <Planned key={suite.slug} factory={factory} suite={suite} />
      )}
    </Stack>
  );
}
