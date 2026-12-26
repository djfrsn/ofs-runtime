/**
 * The guarantees of a task's application on its page: the last run of their checks, right after
 * the stage it was a part of, and one line among the facts. The task carries the last run only.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  type GuaranteeEnd,
  GuaranteeFact,
  GuaranteeFoot,
  GuaranteeLater,
  GuaranteeProblem,
  type GuaranteeRow,
  Guarantees,
  GuaranteeStack,
  GuaranteeTable,
} from "../../kit/guarantees.tsx";
import type { LineFact } from "../../kit/line-facts.tsx";
import type { FactRow } from "../../kit/record.tsx";
import { useServices } from "../../shell/services.ts";
import { useNarrow } from "../dashboard/narrow.ts";
import { nextOf, type NextWords } from "./guarantee-next.ts";
import type { FindingsData } from "./guarantee-reads.ts";
import { countsOf, rowOf } from "./guarantee-words.ts";
import { isStarting } from "./path.ts";
import { blueprintQuery, type TaskData } from "./reads.ts";
import type { Source } from "./rows.ts";
import { ago } from "./words.ts";
import { StageName } from "../../kit/stage-name.tsx";

const said = (...words: readonly (string | undefined)[]) =>
  words.filter((one) => one !== undefined);

const capital = (word: string) =>
  word.slice(0, 1).toUpperCase() + word.slice(1);

/** What a run comes to: the count that matters most, and all of them in two orders. */
function standing(run: FindingsData) {
  const { kept, broken, unknown, word } = countsOf(run.findings);
  const keptText = kept > 0 ? `${kept} kept` : undefined;
  const brokenText = broken > 0 ? `${broken} broke` : undefined;
  const unknownText = unknown > 0 ? `${unknown} ${word}` : undefined;
  const nothing =
    run.unreadable === undefined ? "Nothing was checked" : "Not readable";
  const end: GuaranteeEnd =
    broken > 0 ? "broken" : kept > 0 && unknown === 0 ? "kept" : "unknown";
  return {
    end,
    kept,
    pill: brokenText ?? unknownText ?? keptText ?? nothing,
    /** Each under its label, for the card of the line. */
    counts: [
      { label: "Kept", value: kept },
      { label: "Broke", value: broken },
      { label: capital(word), value: unknown },
    ].filter(({ value }) => value > 0),
    /** Where the counts stand alone, what broke comes first. */
    alone: said(brokenText, keptText, unknownText),
  };
}

/** The row of the run, at the time of the visit it was a part of, so that it stands under it. */
export const guaranteeRows: Source = ({ findings: run, stageVisits }) => {
  if (run === undefined) return [];
  const of = stageVisits.find(
    ({ stage, visit }) => stage === run.stage && visit === run.visit,
  );
  return [
    {
      at: of?.startedAt ?? run.at,
      entries: [{ kind: "guarantees", id: "guarantees", run }],
    },
  ];
};

const Words = ({ words }: { readonly words: NextWords }) => (
  <>
    {words.before}
    {words.name !== undefined &&
      (words.gate === true ? (
        <code>{words.name}</code>
      ) : (
        <StageName id={words.name} />
      ))}
    {words.after}
  </>
);

/**
 * The controls of the design under a promise that was not kept; the runtime has neither. A command
 * that did not pass has no measurements to compare.
 */
const later = (row: GuaranteeRow) =>
  row.end === "broken" ? (
    row.found?.marks !== undefined && (
      <GuaranteeLater
        icon="bars"
        text="Compare measurements"
        about={`of ${row.id}`}
      />
    )
  ) : (
    <GuaranteeLater icon="again" text="Measure again" about={row.id} />
  );

/** Where a finding stands: what has to be looked at comes first, and the rest as they ran. */
const ORDER = { broken: 0, error: 1, kept: 2 };

/** A row for each finding. What came of the run is said once, under the first not kept. */
function rowsOf(
  run: FindingsData,
  next: NextWords | undefined,
): readonly GuaranteeRow[] {
  const rows = run.findings
    .toSorted((a, b) => ORDER[a.status] - ORDER[b.status])
    .map(rowOf);
  const first = rows.find(({ found }) => found !== undefined);
  return rows.map((row) =>
    row.found === undefined
      ? row
      : {
          ...row,
          found: {
            ...row.found,
            next:
              row === first && next !== undefined ? (
                <Words words={next} />
              ) : undefined,
            acts: later(row),
          },
        },
  );
}

/** Why there is no finding, or none that can be read. */
function Problem(props: {
  readonly run: FindingsData;
  readonly next: NextWords | undefined;
}) {
  const { run, next } = props;
  const lines = run.unreadable === undefined ? run.errors : [run.unreadable];
  if (lines.length === 0) return null;
  return (
    <GuaranteeProblem
      title={
        run.unreadable === undefined
          ? "Nothing was checked"
          : "The answer of the check cannot be read"
      }
      lines={lines}
      next={next !== undefined && <Words words={next} />}
    />
  );
}

/** What the numbers are of, and that an earlier run is not here. */
const Foot = ({ run }: { readonly run: FindingsData }) => (
  <GuaranteeFoot>
    {run.base !== undefined && (
      <>
        Before is commit <code>{run.base.slice(0, 7)}</code>, which the change
        is measured from.{" "}
      </>
    )}
    Now is the task's work when it was checked.
    {run.runs > 1 && ` This is the last of ${run.runs} checks.`}
  </GuaranteeFoot>
);

/** The check, by its name; that of a stage of its own for it is made from the stage's. */
const Checked = ({ run }: { readonly run: FindingsData }) =>
  run.stage !== undefined && run.name === `stage ${run.stage}` ? (
    <>
      stage <StageName id={run.stage} />
    </>
  ) : (
    <code>{run.name}</code>
  );

export function GuaranteesEntry(props: {
  readonly run: FindingsData;
  readonly task: TaskData;
  readonly now: string;
  /** Open at first. */
  readonly open: boolean;
}) {
  const { run, task, now } = props;
  const { ask } = useServices();
  // Read before the page was drawn, and kept.
  const { data: blueprint } = useQuery(blueprintQuery(ask, task.factory.id));
  const { end, kept, pill, counts } = standing(run);
  const [open, setOpen] = useState(props.open);
  const narrow = useNarrow();
  const next =
    end === "kept" ? undefined : nextOf(task, run, blueprint ?? null);
  const rows = rowsOf(run, next);
  const did = rows.length > 0 ? "Checked" : "Tried";
  const facts: LineFact[] = [
    ...counts,
    // A check runs when the work of its stage is done; a command stage is the check itself.
    ...(run.stage === undefined
      ? []
      : [
          {
            label: `${did} ${run.kind === "check" ? "after" : "at"}`,
            value: <StageName id={run.stage} />,
          },
        ]),
    { label: "When", value: ago(run.at, now) },
  ];
  return (
    <Guarantees
      end={end}
      title={`${kept} ${kept === 1 ? "guarantee" : "guarantees"} kept`}
      pill={pill}
      facts={facts}
      from={
        <>
          From <Checked run={run} />
          <GuaranteeLater
            link
            text="Open in editor"
            about="the file with the guarantees"
          />
        </>
      }
      open={open}
      onOpenChange={setOpen}
      stacked={narrow}
    >
      <Problem run={run} next={next} />
      {rows.length > 0 &&
        (narrow ? (
          <GuaranteeStack rows={rows} />
        ) : (
          <GuaranteeTable
            rows={rows}
            before={run.findings.some(({ before }) => before !== undefined)}
          />
        ))}
      {rows.length > 0 && <Foot run={run} />}
    </Guarantees>
  );
}

/** The line among the facts of a task that has begun: what the last run found; none without a run. */
export function guaranteeFacts(task: TaskData): FactRow[] {
  if (task.status === "queued" || isStarting(task)) return [];
  if (task.findings === undefined) return [];
  const { end, pill, alone } = standing(task.findings);
  const [first = pill, ...more] = alone;
  return [
    {
      label: "Guarantees",
      value: (
        <GuaranteeFact
          end={end}
          text={first}
          more={more.join(" · ") || undefined}
        />
      ),
    },
  ];
}
