import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import { GuaranteeScale, type ScaleMarks } from "./guarantee-scale.tsx";

const ms = (value: number) => ({ value, text: `${value} ms` });

const drawn = (name: string, marks: ScaleMarks): BenchState => ({
  name,
  draw: () => <GuaranteeScale marks={marks} />,
});

const STATES: readonly BenchState[] = [
  drawn("over its limit", {
    bound: "Limit",
    before: ms(41),
    limit: ms(43),
    now: ms(53),
  }),
  drawn("under its limit", {
    bound: "Limit",
    before: { value: 84, text: "84%" },
    limit: { value: 82, text: "82%" },
    now: { value: 71, text: "71%" },
  }),
  drawn("before is beside now", {
    bound: "Limit",
    before: ms(52),
    limit: ms(43),
    now: ms(53),
  }),
  drawn("no number before", { bound: "Pin", limit: ms(12), now: ms(13) }),
  drawn("long numbers", {
    bound: "Limit",
    before: { value: 1_234_000, text: "1,234,000.25" },
    limit: { value: 2_000_000, text: "2,000,000.5" },
    now: { value: 3_234_567, text: "3,234,567.75" },
  }),
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "guarantee-scale",
    title: "GuaranteeScale",
    order: 398,
    states: STATES,
  },
];
