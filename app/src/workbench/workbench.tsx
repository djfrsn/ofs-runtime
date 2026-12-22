/**
 * The workbench (`/workbench` of `ofs ui --next`): the design's tokens, drawn. It is for the
 * people and the tests that build the control room and no part of the app, so nothing links to it.
 */
import { useState } from "react";
import {
  chooseMode,
  type Mode,
  MODES,
  type OpenStorage,
  rememberedMode,
} from "../theme/mode.ts";
import { Colours } from "./colours.tsx";
import { Motion } from "./motion.tsx";
import { Scales, TypeStyles } from "./scales.tsx";
import "./workbench.css";

export function Workbench(props: { readonly openStorage: OpenStorage }) {
  const { openStorage } = props;
  const [mode, setMode] = useState<Mode>(() => rememberedMode(openStorage));
  return (
    <>
      <header className="bench-head">
        <h1>Workbench</h1>
        <div role="group" aria-label="Mode" className="bench-modes">
          {MODES.map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={choice === mode}
              onClick={() => {
                chooseMode(document.documentElement, choice, openStorage);
                setMode(choice);
              }}
            >
              {choice}
            </button>
          ))}
        </div>
      </header>
      <main className="bench-main">
        <Colours mode={mode} />
        <TypeStyles />
        <Scales />
        <Motion />
      </main>
    </>
  );
}
