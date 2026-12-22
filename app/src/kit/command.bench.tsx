import { type BenchState, touched } from "../workbench/bench.tsx";
import { Command } from "./command.tsx";
import { LONG } from "./samples.ts";

export const COMMAND_STATES: readonly BenchState[] = [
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
    name: "long text",
    draw: () => <Command command={`ofs run --request "${LONG}"`} />,
  },
];
