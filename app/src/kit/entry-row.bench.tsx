/** The lines of an agent's conversation: what it did, how each stands, and what it thought. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import { EntryList, EntryRow, type EntryTone, EntryWhy } from "./entry-row.tsx";
import { ResultNote } from "./result.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { Thought } from "./thought.tsx";

function Row(props: {
  readonly tone?: EntryTone;
  readonly shows?: "result" | "json";
  readonly words?: string;
  readonly end?: string;
  readonly empty?: boolean;
}) {
  const { tone = "plain", words = "npm test", end = "exit 0 · 38s" } = props;
  const [shows, setShows] = useHeld(props.shows ?? "nothing");
  const turned = (to: "result" | "json") => ({
    open: shows === to,
    onTurn: () => setShows(shows === to ? "nothing" : to),
  });
  return (
    <ol className="ofs-talk-entries">
      <EntryRow
        icon={tone === "denied" ? "lock" : "terminal"}
        tone={tone}
        title={`Ran ${words}`}
        end={end}
        result={props.empty === true ? undefined : turned("result")}
        json={turned("json")}
        body={
          <ResultNote
            text={shows === "json" ? '{ "kind": "execute" }' : "What came back"}
          />
        }
      >
        Ran <code>{words}</code>
        {tone === "failed" && <EntryWhy text="1 of 214 failed" />}
      </EntryRow>
    </ol>
  );
}

const ROWS: readonly BenchState[] = [
  { name: "closed", draw: () => <Row /> },
  { name: "hover", force: "hover", draw: () => <Row /> },
  { name: "focus", force: "focus", draw: () => <Row /> },
  { name: "open", draw: () => <Row shows="result" /> },
  { name: "its JSON open", draw: () => <Row shows="json" /> },
  { name: "nothing to open", draw: () => <Row empty end="exit 0 · 4s" /> },
  { name: "running", draw: () => <Row tone="now" end="12s" /> },
  { name: "failed", draw: () => <Row tone="failed" end="exit 1 · 38s" /> },
  { name: "not allowed", draw: () => <Row tone="denied" end="factory.yaml" /> },
  {
    name: "rows inside",
    draw: (surface) => (
      <ol className="ofs-talk-entries">
        <EntryRow
          icon="file"
          title="Read 2 files"
          result={{ open: true, onTurn: () => undefined }}
          body={
            <EntryList label={`Read 2 files, on ${surface}`}>
              {["src/flags.ts", "src/settings.ts"].map((path) => (
                <EntryRow key={path} icon="file" title={path} end="8 lines">
                  Read <code>{path}</code>
                </EntryRow>
              ))}
            </EntryList>
          }
        >
          Read 2 files
        </EntryRow>
      </ol>
    ),
  },
  { name: "long text", draw: () => <Row words={UNBROKEN} tone="failed" /> },
];

const THOUGHTS: readonly BenchState[] = [
  {
    name: "a thought",
    draw: () => (
      <ol className="ofs-talk-entries">
        <Thought time="9s">
          <p>It expected “on” and got “off”: the choice is not kept.</p>
        </Thought>
      </ol>
    ),
  },
  {
    name: "without a time",
    draw: () => (
      <ol className="ofs-talk-entries">
        <Thought>
          <p>The test comes first.</p>
        </Thought>
      </ol>
    ),
  },
  {
    name: "long text",
    draw: () => (
      <ol className="ofs-talk-entries">
        <Thought time="1h 12m">
          <p>{`${LONG} ${UNBROKEN}`}</p>
          <p>{LONG}</p>
        </Thought>
      </ol>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "entry-row", title: "Entry row", states: ROWS },
  { id: "thought", title: "Thought", states: THOUGHTS },
];
