import {
  type BenchState,
  touched,
  type BenchSection,
} from "../workbench/bench.tsx";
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
    name: `${of}, optional`,
    draw: () => <Field label="Name" optional hint={HINT} />,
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
  {
    name: `${of}, keeps its draft`,
    draw: (surface) => (
      <Field
        label="Note"
        hint="A reload finds what is typed here."
        keep={`workbench:${of}:${surface}`}
      />
    ),
  },
];

const FIELD_STATES: readonly BenchState[] = [
  ...statesOf("field", TextField),
  ...statesOf("textarea", TextArea),
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "field",
    title: "Field",
    order: 30,
    states: FIELD_STATES,
    narrow: true,
  },
];
