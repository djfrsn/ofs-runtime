/**
 * Planning a run of a suite, at `/<factory>/benchmarks/<suite>/new`, as the design's board
 * `BenchNew` has it: the suite's tasks and configurations to take or leave, the trials of each,
 * and what the plan comes to. The page starts no run: no process of the runtime takes a queued
 * benchmark yet, so the button is off and the plan is given as the command that runs it.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Section, Words } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { TextField } from "../../kit/field.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Grid, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Off } from "../../kit/off.tsx";
import { Estimate, PlanFoot, PlanRows, Stepper } from "../../kit/run-plan.tsx";
import { Text } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import {
  aboutTime,
  commandOf,
  costWords,
  estimateOf,
  estimateQuery,
  formulaWords,
  noteWords,
  type Plan,
} from "./estimate.ts";
import type { SuiteData } from "./reads.ts";

const ABOUT =
  "Pick the tasks, configurations and trials. A benchmark runs in clean worktrees, on this machine.";

/** The most trials of a task under a configuration the form plans. */
const MOST_TRIALS = 20;

const refWords = (refs: SuiteData["tasks"][number]["refs"]) =>
  refs
    .map(({ repository, commit }) => `${repository} @ ${commit.slice(0, 7)}`)
    .join(", ");

const toggled = (chosen: ReadonlySet<string>, value: string) => {
  const next = new Set(chosen);
  if (!next.delete(value)) next.add(value);
  return next;
};

/** `2 of 6 selected`, and a control that takes all or none. */
function useChosen(all: readonly string[]) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(all));
  const every = chosen.size === all.length;
  return {
    chosen,
    toggle: (value: string) => setChosen(toggled(chosen, value)),
    words: `${chosen.size} of ${all.length} selected`,
    all: (
      <Button look="link" onClick={() => setChosen(new Set(every ? [] : all))}>
        {every ? "Clear" : "Select all"}
      </Button>
    ),
    /** In the order of the suite, which is the order they run in. */
    list: all.filter((one) => chosen.has(one)),
  };
}

/** The part of the address after a suite that plans a run of it; no run has such an id. */
export const NEW = "new";

/** The way from a suite to the form that plans a run of it. */
export const PlanLink = (props: {
  readonly factory: string;
  readonly suite: string;
}) => (
  <ButtonLink
    look="primary"
    text="Run"
    icon={<Icon name="play" />}
    to={{
      kind: "inside",
      path: placeOf(props.factory, "benchmarks", props.suite, NEW),
    }}
  />
);

type Chosen = ReturnType<typeof useChosen>;

/** What the plan comes to, and under it the command that runs it. */
function Summary(props: {
  readonly factory: string;
  readonly suite: SuiteData;
  readonly plan: Plan;
}) {
  const { factory, suite, plan } = props;
  const { ask } = useServices();
  const earlier = useQuery(estimateQuery(ask, factory, suite.slug)).data;
  const estimated = estimateOf(plan, earlier);
  const back = placeOf(factory, "benchmarks", suite.slug);
  return (
    <>
      <Estimate
        title="Estimate"
        figures={[
          { value: String(estimated.trials), unit: "trials" },
          estimated.durationMs === null
            ? { value: "—", unit: "no time estimate" }
            : {
                value: aboutTime(estimated.durationMs),
                unit: "on this machine",
              },
        ]}
        lines={[
          { label: "Cost", value: costWords(estimated), strong: true },
          { label: "Formula", value: formulaWords(plan) },
        ]}
        out={<Link text="Cancel" to={{ kind: "inside", path: back }} small />}
        note={
          earlier === undefined
            ? "Reading what earlier trials took."
            : noteWords(estimated, earlier.runs)
        }
      >
        <Off
          text="Queue benchmark run"
          about="the command below queues the run"
          look="primary"
          size="full"
        />
      </Estimate>
      <Section title="Run it from a terminal" level={2} look="thing">
        <Stack gap="small">
          <Text
            look="note"
            text="A run cannot be queued from the page yet. This command queues the plan as it stands: a comparison has at least 20 tasks and 3 trials, and a smaller one is refused."
          />
          {estimated.trials === 0 ? (
            <Text look="note" text="Nothing is picked." />
          ) : (
            <Command
              command={commandOf(factory, suite.slug, plan, {
                tasks: suite.tasks.length,
                configurations: suite.configurations.length,
              })}
            />
          )}
        </Stack>
      </Section>
    </>
  );
}

/** What a run is of: the suite's tasks and configurations, each to take or leave. */
function Picks(props: {
  readonly suite: SuiteData;
  readonly tasks: Chosen;
  readonly configurations: Chosen;
}) {
  const { suite, tasks, configurations } = props;
  return (
    <>
      <Section
        title="Tasks"
        look="rows"
        beside={`${tasks.words} · pinned to commits`}
        action={tasks.all}
      >
        <PlanRows
          items={suite.tasks.map((task) => ({
            value: task.slug,
            label: task.title,
            detail:
              task.checks === 1
                ? "Proof: 1 check of its own"
                : `Proof: ${task.checks} checks of its own`,
            end: refWords(task.refs),
          }))}
          chosen={tasks.chosen}
          onToggle={tasks.toggle}
        />
      </Section>
      <Section
        title="Configurations"
        look="rows"
        beside={`${configurations.words} · each task runs once per configuration per trial`}
        action={configurations.all}
      >
        <PlanRows
          items={suite.configurations.map((one) => ({
            value: one.name,
            label: one.name,
            detail:
              one.overrides === "" ? "The factory as it is" : one.overrides,
          }))}
          chosen={configurations.chosen}
          onToggle={configurations.toggle}
        />
        <PlanFoot>
          <Off
            text="Add configuration"
            about="a configuration is declared in the suite's file"
            look="link"
            icon="add"
          />
        </PlanFoot>
      </Section>
    </>
  );
}

/** Drawn and off: a run is named and reads the factory's files when it starts. */
const TheRun = () => (
  <Section title="The run" name="Run name and factory commit" look="thing">
    <Grid columns={2}>
      <TextField
        label="Run name"
        value=""
        placeholder="Named by the runtime"
        disabled
        hint="Not built yet: a run is named b-… when it starts."
        readOnly
      />
      <TextField
        label="Factory commit"
        value=""
        placeholder="The factory's files as they are"
        disabled
        hint="Not built yet: a run reads the files on this machine."
        readOnly
      />
    </Grid>
  </Section>
);

function Planned(props: {
  readonly factory: string;
  readonly suite: SuiteData;
}) {
  const { factory, suite } = props;
  const tasks = useChosen(suite.tasks.map(({ slug }) => slug));
  const configurations = useChosen(
    suite.configurations.map(({ name }) => name),
  );
  const [trials, setTrials] = useState(1);
  const plan = {
    tasks: tasks.list,
    configurations: configurations.list,
    trials,
  };
  const judge =
    suite.judgeModel === undefined
      ? "the built-in correctness judge"
      : `the built-in correctness judge (${suite.judgeModel})`;
  return (
    <WithAside
      label="What the plan comes to"
      aside={<Summary factory={factory} suite={suite} plan={plan} />}
    >
      <TheRun />
      <Picks suite={suite} tasks={tasks} configurations={configurations} />
      <Section title="Scorers" look="rows">
        <Words>
          <Text
            text={`A trial is decided by its task's own checks and read by ${judge}, which is not validated: its grades are not shown. The factory's scorers grade tasks, not trials.`}
          />
          <Row>
            <Off
              text="Add a scorer"
              about="a benchmark runs its checks and one judge"
              icon="add"
            />
          </Row>
        </Words>
      </Section>
      <Section
        title="Trials per task"
        look="thing"
        under="More trials smooth out flaky results. Each is a run of its own."
        action={
          <Stepper
            label="Trials per task"
            value={trials}
            min={1}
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
