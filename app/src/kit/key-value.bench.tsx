import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { KeyValue } from "./key-value.tsx";
import { ELSEWHERE, LONG, UNBROKEN } from "./samples.ts";

const KEY_VALUE_STATES: readonly BenchState[] = [
  {
    name: "Every type",
    draw: () => (
      <KeyValue
        pairs={[
          { label: "Blueprint", value: { type: "text", text: "web" } },
          {
            label: "Turns",
            value: { type: "number", value: 1204, unit: "turns" },
          },
          {
            label: "Started",
            value: { type: "time", at: "2026-12-22T14:05:09Z" },
          },
          {
            label: "State",
            value: {
              type: "status",
              tone: "pending",
              word: "running",
              live: true,
            },
          },
          {
            label: "Pull request",
            value: { type: "link", text: "#12", to: ELSEWHERE },
          },
          {
            label: "Trend",
            value: { type: "sparkline", values: [3, 5, null, 4, 9] },
          },
        ]}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <KeyValue
        pairs={[
          { label: LONG, value: { type: "text", text: LONG } },
          { label: UNBROKEN, value: { type: "text", text: UNBROKEN } },
        ]}
      />
    ),
  },
  {
    name: "No text",
    draw: () => (
      <KeyValue
        pairs={[
          { label: "Name", value: { type: "text", text: "" } },
          { label: "Cost", value: { type: "number", value: null } },
        ]}
      />
    ),
  },
  {
    name: "Empty",
    draw: () => <KeyValue pairs={[]} empty="No setting was changed" />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "key-value", title: "KeyValue", order: 260, states: KEY_VALUE_STATES },
];
