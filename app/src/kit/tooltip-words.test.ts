// @module-tag ordinary
/**
 * Every tooltip of the page is one sentence, two at the most, in plain words
 * (docs/design/language.md, "Words"): the texts are read from the source of the page.
 */
import { expect, test } from "vitest";
import {
  sentencesIn,
  type TooltipText,
  tooltipTexts,
} from "./tooltip-texts.ts";

const FILES = import.meta.glob<string>(
  [
    "../**/*.{ts,tsx}",
    "!../**/*.test.{ts,tsx}",
    "!../**/*.bench.{ts,tsx}",
    "!../**/seed*.ts",
    "!../**/*-seed.ts",
  ],
  { eager: true, query: "?raw", import: "default" },
);

const MOST = 2;

/** `costUsd`, `task.ended`, `turn_id`: a name of the log or of a setting; a file's name is none. */
const FIELD =
  /\b[a-z]+[A-Z]\w*|\b[a-z]+_[a-z]\w*|\b[a-z]+\.(?!(?:md|yaml|json)\b)[a-z]\w*/;

const overIn = (texts: readonly TooltipText[]) =>
  texts
    .filter(({ text }) => sentencesIn(text) > MOST || FIELD.test(text))
    .map(({ at, text }) => `${at} says “${text}”`);

const over = (files: Record<string, string>) =>
  overIn(tooltipTexts(new Map(Object.entries(files))));

const found = tooltipTexts(new Map(Object.entries(FILES)));

test("no tooltip of the page has a third sentence, or the name of an event or a field", () => {
  expect(
    overIn(found),
    "A tooltip is one sentence, two at the most: docs/design/language.md, “Words”",
  ).toEqual([]);
});

test("the texts of the page are found, also those that come through other files", () => {
  const texts = found.map(({ text }) => text);
  for (const text of [
    // Written where the tooltip is.
    "There is no period before to compare with",
    // Through a list and two components.
    "Average agent working time behind each merged PR.",
    // Through a function that adds a sentence.
    "Average agent cost of each PR merged in this range. Some turns reported no cost, so the real cost may be higher.",
    // Through a constant's key and an object given to a component.
    "Times you redirected work that was not stuck. They do not lower Done autonomously.",
    // Through what a function gives back, spread into a component.
    "Some turns recorded no time, so the real time may be higher.",
  ])
    expect(texts).toContain(text);
});

const THREE = "One thing. Another thing. A third.";

test.each([
  ["written in its place", `const A = () => <Tooltip text="${THREE}" />;`],
  ["the browser's own", `const A = () => <span title="${THREE}" />;`],
  [
    "a constant and a sentence after it",
    `const TWO = "One thing. Another."; const A = () => <Tooltip text={\`\${TWO} A third.\`} />;`,
  ],
  [
    "words with a note under them",
    `const A = () => <Tooltip text="One thing. Another." note="A third." />;`,
  ],
  [
    "one of two",
    `const A = (p) => <Tooltip text={p.on ? "Good." : "${THREE}"} />;`,
  ],
  [
    "parts that are joined",
    `const A = () => <Tooltip text={["One.", "Two.", "Three."].filter(Boolean).join(" ")} />;`,
  ],
])("three sentences are found and named: %s", (_name, source) => {
  const [first, ...rest] = over({ "a.tsx": source });
  expect(first).toMatch(/^a\.tsx:1 says “One/);
  expect(rest).toEqual([]);
});

test("three sentences are found through a component of another file, and named where they are shown", () => {
  expect(
    over({
      "kpi.tsx": `export function Kpi(props) {
  const { label, detail = "" } = props;
  return <Tooltip text={detail}>{label}</Tooltip>;
}`,
      "words.ts": `export const MEANS = { spend: "${THREE}" };`,
      "page.tsx": `const items = () => [{ label: "Spend", about: MEANS.spend }];
export const Page = () => items().map((item) => <Kpi label={item.label} detail={item.about} />);`,
    }),
  ).toEqual([`kpi.tsx:3 says “${THREE}”`]);
});

test("a name of the log is found; two plain sentences, a file and a paragraph of the page are not", () => {
  expect(
    over({
      "a.tsx": `const A = () => <Tooltip text="The sum of usage.costUsd." />;
const B = () => <Tooltip text="Spend in this range. Set in factory.yaml." />;
const C = () => <Notice text="${THREE}">${THREE}</Notice>;`,
    }),
  ).toEqual(["a.tsx:1 says “The sum of usage.costUsd.”"]);
});
