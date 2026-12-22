import { LONG_TEXT, OnSurfaces, State, Touched } from "../workbench/states.tsx";
import { Command } from "./command.tsx";

const states = () => (
  <>
    <Touched of="command" draw={() => <Command command="ofs watch t-12" />} />
    <State name="copied">
      <Command command="ofs watch t-12" said="copied" />
    </State>
    <State name="not copied">
      <Command command="ofs watch t-12" said="refused" />
    </State>
    <State name="long text">
      <Command command={`ofs run --request "${LONG_TEXT}"`} />
    </State>
  </>
);

export const CommandBench = () => <OnSurfaces states={states} />;
