/**
 * The workbench (`/workbench` of `ofs ui --next`): the design's tokens, drawn, and each component in
 * every state at `/workbench?section=<id>`. It is for the people and the tests that build the
 * control room and no part of the app, so nothing links to it.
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

const Tokens = (props: { readonly mode: Mode }) => (
  <main className="bench-main">
    <Colours mode={props.mode} />
    <TypeStyles />
    <Scales />
    <Motion />
  </main>
);

/** One component's section. A page of its own, so that only what it draws can move on it. */
function Component(props: { readonly id: string }) {
  const section = SECTIONS.find(({ id }) => id === props.id);
  return (
    <main className="bench-component">
      {section === undefined ? (
        <p>There is no section “{props.id}”. The list above has them all.</p>
      ) : (
        <Section title={section.title}>
          <Bench
            states={section.states}
            on={section.on}
            narrow={section.narrow}
          />
        </Section>
      )}
    </main>
  );
}

export function Workbench(props: {
  readonly openStorage: OpenStorage;
  /** The id of the component to draw; the tokens without one. */
  readonly section?: string | null;
}) {
  const { openStorage, section = null } = props;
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
        <nav aria-label="Sections" className="bench-nav">
          <a href="/workbench" aria-current={section === null && "page"}>
            Tokens
          </a>
          {SECTIONS.map(({ id, title }) => (
            <a
              key={id}
              href={`/workbench?section=${id}`}
              aria-current={section === id && "page"}
            >
              {title}
            </a>
          ))}
        </nav>
      </header>
      {section === null ? <Tokens mode={mode} /> : <Component id={section} />}
    </>
  );
}
