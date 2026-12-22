import { type BenchState, touched } from "../workbench/bench.tsx";
import { TextArea, TextField } from "./field.tsx";
import { LONG } from "./samples.ts";

const HINT = "Shown wherever the task is listed.";

const statesOf = (
  of: string,
  Field: typeof TextField | typeof TextArea,
): BenchState[] => [
  ...touched(of, () => (
    <Field label="Name" hint={HINT} defaultValue="Fix login" />
  )),
  {
    name: `${of}, empty`,
    draw: () => <Field label="Name" placeholder="A few words" />,
  },
  {
    name: `${of}, disabled`,
    draw: () => (
      <Field label="Name" hint={HINT} defaultValue="Fix login" disabled />
    ),
  },
  {
    name: `${of}, error`,
    draw: () => (
      <Field label="Name" hint={HINT} error="Give the task a name." />
    ),
  },
  {
    name: `${of}, long text`,
    draw: () => (
      <Field label={LONG} hint={LONG} defaultValue={`${LONG} ${LONG}`} />
    ),
  },
];

export const FIELD_STATES: readonly BenchState[] = [
  ...statesOf("field", TextField),
  ...statesOf("textarea", TextArea),
];
