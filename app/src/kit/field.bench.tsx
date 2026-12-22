import { LONG_TEXT, OnSurfaces, State, Touched } from "../workbench/states.tsx";
import { TextArea, TextField } from "./field.tsx";

const FIELDS = [
  { of: "field", Field: TextField },
  { of: "textarea", Field: TextArea },
];

const HINT = "Shown wherever the task is listed.";

const states = () =>
  FIELDS.map(({ of, Field }) => (
    <div key={of} className="bench-states">
      <Touched
        of={of}
        draw={() => <Field label="Name" hint={HINT} defaultValue="Fix login" />}
      />
      <State name={`${of}, empty`}>
        <Field label="Name" placeholder="A few words" />
      </State>
      <State name={`${of}, disabled`}>
        <Field label="Name" hint={HINT} defaultValue="Fix login" disabled />
      </State>
      <State name={`${of}, error`}>
        <Field label="Name" hint={HINT} error="Give the task a name." />
      </State>
      <State name={`${of}, long text`}>
        <Field
          label={LONG_TEXT}
          hint={LONG_TEXT}
          defaultValue={`${LONG_TEXT} ${LONG_TEXT}`}
        />
      </State>
    </div>
  ));

export const FieldBench = () => (
  <OnSurfaces states={states} on={["surface-window", "surface-card"]} />
);
