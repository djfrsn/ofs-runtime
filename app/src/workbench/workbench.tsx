/**
 * The workbench (`/workbench` of `ofs ui --next`): the design's tokens, drawn, and with
 * `?part=<id>` one component in every state it has. It is for the people and the tests that build
 * the control room and no part of the app, so nothing links to it.
 */
import { useState } from "react";
import {
  chooseMode,
  type Mode,
  MODES,
  type OpenStorage,
  rememberedMode,
} from "../theme/mode.ts";
import { Bench } from "./bench.tsx";
import { Colours } from "./colours.tsx";
import { Motion } from "./motion.tsx";
import { Scales, TypeStyles } from "./scales.tsx";
import { Section } from "./section.tsx";
import { SECTIONS } from "./sections.ts";
import "./workbench.css";

export function Workbench(props: {
  readonly openStorage: OpenStorage;
  /** The component to draw; the tokens without one. */
  readonly part?: string | null;
}) {
  const { openStorage } = props;
  const part = SECTIONS.find(({ id }) => id === props.part);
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
      <nav className="bench-nav" aria-label="Sections">
        <a
          href="/workbench"
          aria-current={part === undefined ? "page" : undefined}
        >
          Tokens
        </a>
        {SECTIONS.map(({ id, title }) => (
          <a
            key={id}
            href={`/workbench?part=${id}`}
            aria-current={id === part?.id ? "page" : undefined}
          >
            {title}
          </a>
        ))}
      </nav>
      {part === undefined ? (
        <main className="bench-main">
          <Colours mode={mode} />
          <TypeStyles />
          <Scales />
          <Motion />
        </main>
      ) : (
        <main className="bench-parts">
          <Section title={part.title}>
            <Bench states={part.states} />
          </Section>
        </main>
      )}
    </>
  );
}
