/** The fields of the form of a new loop, group by group as the design's board `LoopNew` has them. */
import {
  type LoopField,
  nextTimes,
} from "../../../../src/app/act-automation-file.ts";
import {
  ActivateRow,
  FormFields,
  FormGroup,
  FormGroups,
  FormHint,
  PickCards,
} from "../../kit/automation-form.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { Select, type SelectOption } from "../../kit/select.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { useClock } from "../../shell/clock.ts";
import {
  type LoopChoices,
  type LoopErrors,
  type LoopForm,
  PROBLEMS,
  proposalOff,
  scheduleOf,
} from "./loop-form.ts";

interface FieldsProps {
  readonly form: LoopForm;
  readonly errors: LoopErrors;
  readonly choices: LoopChoices;
  /** Tells the form what changed, and nothing else of it. */
  readonly change: (next: Partial<LoopForm>) => void;
}

const WATCHES = [
  {
    value: "problems",
    icon: "warning",
    title: "Repeated problems",
    line: "Failures that come back across tasks.",
  },
  {
    value: "grades",
    icon: "scorers",
    title: "Failed grades",
    line: "Tasks a scorer failed.",
  },
  {
    value: "command",
    icon: "code",
    title: "A command",
    line: "Problems your own script lists.",
  },
] as const;

const STARTS = [
  {
    value: "proposal",
    icon: "improvement",
    title: "A proposal",
    line: "Suggests one change to the factory. You approve it first.",
  },
  {
    value: "fix",
    icon: "tasks",
    title: "A fix task",
    line: "Starts work right away, and stops at the blueprint's gates.",
  },
] as const;

const REPEATS = [
  { value: "hour", label: "Every hour" },
  { value: "day", label: "Every day" },
  { value: "monday", label: "Every Monday" },
  { value: "landing", label: "After each landing", off: "Not built yet" },
] as const;

const PROBLEM_OPTIONS = Object.entries(PROBLEMS).map(([value, label]) => ({
  value,
  label,
}));

const DAY_OPTIONS = ["7", "14", "30"].map((value) => ({
  value,
  label: `${value} days`,
}));

const OPEN_OPTIONS = ["1", "2", "3"].map((value) => ({ value, label: value }));

/** The stages by their names, after `any`, which leaves the stage out of the file. */
const stageOptions = (
  any: string,
  stages: readonly { readonly name: string; readonly starts?: boolean }[],
): SelectOption[] => [
  { value: "", label: any },
  ...stages.map(({ name, starts = true }) => ({
    value: name,
    label: stageName(name),
    off: starts ? undefined : "a loop's task may not enter here",
  })),
];

/** A number, typed. */
const NumberField = (props: {
  readonly of: FieldsProps;
  readonly field: LoopField & ("min" | "tasks");
  readonly label: string;
}) => (
  <TextField
    label={props.label}
    inputMode="numeric"
    autoComplete="off"
    value={props.of.form[props.field]}
    error={props.of.errors[props.field]}
    onChange={(event) => props.of.change({ [props.field]: event.target.value })}
  />
);

/** What of the log it looks at: one kind of problem, or one scorer, and in which stage. */
function Watched({ form, errors, choices, change }: FieldsProps) {
  if (form.kind === "command")
    return (
      <FormFields>
        <TextField
          label="Command"
          hint="Runs in the factory's folder and prints one JSON object to a line, each with a key."
          spellCheck={false}
          autoComplete="off"
          value={form.run}
          error={errors.run}
          onChange={(event) => change({ run: event.target.value })}
        />
      </FormFields>
    );
  const scorer = choices.scorers.find(({ name }) => name === form.grades);
  const stages =
    form.kind === "problems"
      ? choices.stages.map(({ name }) => name)
      : (scorer?.stages ?? []);
  return (
    <FormFields>
      {form.kind === "problems" ? (
        <Select
          label="Problem"
          options={PROBLEM_OPTIONS}
          value={form.problems}
          error={errors.problems}
          onChange={(problems) => change({ problems })}
        />
      ) : (
        <Select
          label="Scorer"
          options={[
            { value: "", label: "Choose a scorer" },
            ...choices.scorers.map(({ name }) => ({
              value: name,
              label: name,
            })),
          ]}
          value={form.grades}
          error={errors.grades}
          hint={
            choices.scorers.length === 0
              ? "This factory has no scorer."
              : "Its grades count once it is validated. Until then the loop starts nothing."
          }
          // Another scorer grades other stages.
          onChange={(grades) => change({ grades, at: "" })}
        />
      )}
      <Select
        label="Stage"
        options={stageOptions(
          "Any stage",
          stages.map((name) => ({ name })),
        )}
        value={form.at}
        error={errors.at}
        onChange={(at) => change({ at })}
      />
    </FormFields>
  );
}

/** How many of them, in how many tasks and how long back, make it start something. */
const Enough = (props: FieldsProps) => (
  <FormGroup label="When it's enough">
    <FormFields>
      <NumberField of={props} field="min" label="Problems" />
      <NumberField of={props} field="tasks" label="Different tasks" />
      <Select
        label="Seen in the last"
        width="short"
        options={DAY_OPTIONS}
        value={props.form.days}
        error={props.errors.days}
        onChange={(days) => props.change({ days })}
      />
    </FormFields>
  </FormGroup>
);

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const two = (part: number) => String(part).padStart(2, "0");

/** `Thu 24 Dec 06:00`, as a clock `offsetMinutes` east of UTC shows it. */
function timeWords(at: number, offsetMinutes: number): string {
  const there = new Date(at + offsetMinutes * 60_000);
  return `${DAYS[there.getUTCDay()]} ${there.getUTCDate()} ${MONTHS[there.getUTCMonth()]} ${two(there.getUTCHours())}:${two(there.getUTCMinutes())}`;
}

const offsetWords = (minutes: number) =>
  `UTC${minutes < 0 ? "-" : "+"}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}`;

function When({ form, errors, choices, change }: FieldsProps) {
  const now = useClock(choices.now);
  const schedule = scheduleOf(form, choices.zone);
  const { offsetMinutes } = schedule;
  const next = /^\d\d:\d\d$/.test(schedule.time)
    ? nextTimes(schedule, now, 3)
    : [];
  const daily = form.repeat !== "hour";
  return (
    <FormGroup label="When it runs">
      <FormFields>
        <Select
          label="Repeat"
          width="wide"
          options={REPEATS}
          value={form.repeat}
          onChange={(value) => {
            const chosen = REPEATS.find((one) => one.value === value)?.value;
            if (chosen !== undefined && chosen !== "landing")
              change({ repeat: chosen });
          }}
        />
        {daily && (
          <>
            <TextField
              label="At"
              type="time"
              value={form.time}
              error={errors.time}
              onChange={(event) => change({ time: event.target.value })}
            />
            <Select
              label="Time zone"
              width="wide"
              options={[
                {
                  value: "machine",
                  label: `This machine (${choices.zone.name})`,
                },
                { value: "utc", label: "UTC" },
              ]}
              value={form.zone}
              onChange={(zone) =>
                change({ zone: zone === "utc" ? "utc" : "machine" })
              }
            />
          </>
        )}
      </FormFields>
      {next.length > 0 && (
        <FormHint
          text={`Next three: ${next.map((at) => timeWords(at, offsetMinutes)).join(" · ")}`}
        />
      )}
      {daily && form.zone === "machine" && choices.zone.name !== "UTC" && (
        <FormHint
          text={`The runner reads a schedule in UTC, so the file has the time in UTC as it is now (${offsetWords(offsetMinutes)}). When the clocks change here, it runs at another hour until you change the file.`}
        />
      )}
    </FormGroup>
  );
}

function Starts({ form, errors, choices, change }: FieldsProps) {
  const off = proposalOff(form, choices);
  const proposes = form.starts === "proposal" && off === undefined;
  return (
    <>
      <FormGroup label="What it starts">
        <PickCards
          label="What it starts"
          cards={STARTS.map((card) =>
            card.value === "proposal" ? { ...card, off } : card,
          )}
          value={proposes ? "proposal" : "fix"}
          onPick={(value) => {
            const starts = STARTS.find((one) => one.value === value)?.value;
            if (starts !== undefined) change({ starts });
          }}
        />
        {proposes && errors.stage !== undefined && (
          <FormHint text={`Error: ${errors.stage}`} />
        )}
      </FormGroup>
      {!proposes && (
        <Select
          label="Start at stage"
          width="half"
          options={stageOptions("The blueprint's start", choices.stages)}
          value={form.stage}
          error={errors.stage}
          onChange={(stage) => change({ stage })}
        />
      )}
      <TextArea
        label="What to tell it"
        optional
        hint="Goes to the agent with each problem the loop finds."
        rows={4}
        value={form.tell}
        error={errors.tell}
        onChange={(event) => change({ tell: event.target.value })}
      />
    </>
  );
}

export function LoopFields(props: FieldsProps) {
  const { form, errors, change } = props;
  return (
    <FormGroups>
      <TextField
        label="Name"
        hint="How it's listed on Automations. It gives the file's folder too."
        autoComplete="off"
        value={form.name}
        error={errors.name}
        onChange={(event) => change({ name: event.target.value })}
      />
      <FormGroup label="What it watches">
        <PickCards
          label="What it watches"
          cards={WATCHES}
          value={form.kind}
          onPick={(value) => {
            const kind = WATCHES.find((one) => one.value === value)?.value;
            if (kind !== undefined) change({ kind, at: "" });
          }}
        />
        <Watched {...props} />
      </FormGroup>
      {form.kind !== "command" && <Enough {...props} />}
      <When {...props} />
      <Starts {...props} />
      <Select
        label="Open at the same time"
        width="half"
        options={OPEN_OPTIONS}
        value={form.maxOpen}
        error={errors.maxOpen}
        hint="With this many of its tasks open, it starts none until one ends."
        onChange={(maxOpen) => change({ maxOpen })}
      />
      <ActivateRow
        title="Turn on now"
        under="Runs from its next time."
        checked={form.on}
        onChange={(on) => change({ on })}
      />
    </FormGroups>
  );
}
