/**
 * The proof page (`/workbench/proof`, slice 0 of docs/design/ui-transition.md): each library the new
 * control room is to be built on, used once under the server's policy. Its colours and type are the
 * design's tokens; it is no part of the control room, which is `shell/shell.tsx`.
 */
import { CSPProvider } from "@base-ui/react/csp-provider";
import type { ReactNode } from "react";
import { Chart } from "./chart.tsx";
import { Code } from "./code.tsx";
import { LiveValue, type OpenStream } from "./live-value.tsx";
import { LongList } from "./long-list.tsx";
import { Markdown } from "./markdown.tsx";
import { DialogProof, PopoverProof, ToastProof } from "./overlays.tsx";
import { Palette } from "./palette.tsx";
import "./styles.css";

const NOTE = `The runtime ran **two checks** and both passed:

- \`npm run typecheck\`
- \`npm run test\`

Read [the specification](https://github.com/warpdotdev/open-factory-spec) for the rest.`;

function Section(props: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={props.title}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  );
}

export function App(props: { readonly openStream: OpenStream }) {
  return (
    // Base UI would add a <style> element for its select, which the policy refuses; the rule it
    // holds is in styles.css instead.
    <CSPProvider disableStyleElements>
      <header>
        <h1>Control room, next: the proof</h1>
        <p>
          Every library the new page is built on, once, under the server's
          policy. The page people use is <code>ofs ui</code>.
        </p>
      </header>
      <main>
        <Section title="Live value">
          <LiveValue openStream={props.openStream} />
        </Section>
        <Section title="Overlays">
          <div className="row">
            <DialogProof />
            <PopoverProof />
            <ToastProof />
            <Palette />
          </div>
        </Section>
        <Section title="Chart">
          <Chart />
        </Section>
        <Section title="Code">
          <Code />
        </Section>
        <Section title="Markdown">
          <Markdown text={NOTE} />
        </Section>
        <Section title="Long list">
          <LongList />
        </Section>
      </main>
    </CSPProvider>
  );
}
