import {
  type BenchState,
  touched,
  type BenchSection,
  ANYWHERE,
} from "../workbench/bench.tsx";
import { Command } from "./command.tsx";
import { LONG } from "./samples.ts";

const COMMAND_STATES: readonly BenchState[] = [
  ...touched("command", () => <Command command="ofs watch t-12" />),
  {
    name: "copied",
    draw: () => <Command command="ofs watch t-12" said="copied" />,
  },
  {
    name: "not copied",
    draw: () => <Command command="ofs watch t-12" said="refused" />,
  },
  {
    name: "quiet",
    draw: () => <Command look="quiet" command="ofs answer g-12 approve" />,
  },
  {
    name: "quiet, long text",
    draw: () => (
      <Command look="quiet" command={`ofs run --request "${LONG}"`} />
    ),
  },
  {
    name: "long text",
    draw: () => <Command command={`ofs run --request "${LONG}"`} />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "command",
    title: "Command",
    order: 180,
    states: COMMAND_STATES,
    ...ANYWHERE,
  },
];
