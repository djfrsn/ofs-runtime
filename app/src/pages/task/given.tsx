/**
 * What a stage gave a gate, as rows. A structured output has a row for each of its fields, in
 * words, and one for the JSON itself; any other text is one row.
 */
import type { ReactNode } from "react";
import { z } from "zod";
import { AgentText } from "../../kit/agent-text.tsx";
import { firstWords } from "../../kit/first-words.ts";
import { QuestionList, QuestionRow } from "../../kit/question.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { Markdown, MarkdownLine } from "../../markdown.tsx";

const AnyJson = z.json();
const Fields = z.record(z.string(), AnyJson);
const List = z.array(AnyJson);

type Json = z.infer<typeof AnyJson>;

const listOf = (value: Json) => List.safeParse(value).data;

/** `leftOut`, `left_out` and `left-out` are "Left out". */
const labelOf = (key: string) =>
  stageName(key.replaceAll(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase());

/** The path of a file: among words it is set as code. */
const PATH = /^(?:[\w@.-]+\/)+[\w@.-]*$|^[\w@-]+\.[a-z]{1,5}$/;

const NOTHING = "None";

/** A value that holds no others, in words; undefined for one that does. */
function plainOf(value: Json): string | undefined {
  if (value === null || value === "") return NOTHING;
  if (value === true) return "Yes";
  if (value === false) return "No";
  const text = z.string().safeParse(value).data;
  if (text !== undefined) return PATH.test(text) ? `\`${text}\`` : text;
  return z.number().safeParse(value).data?.toLocaleString("en-US");
}

const isEmpty = (value: Json) =>
  value === null || value === "" || listOf(value)?.length === 0;

/** The fields of an object that say something. */
const fieldsOf = (value: Json) =>
  Object.entries(Fields.safeParse(value).data ?? {}).filter(
    ([, one]) => !isEmpty(one),
  );

/** Any value on one line, as Markdown, for a row that is closed. */
function lineOf(value: Json): string {
  const plain = plainOf(value);
  if (plain !== undefined)
    return plain.startsWith("`") ? plain : firstWords(plain);
  // The first field of a thing is what it is called.
  const called = fieldsOf(value)[0]?.[1];
  const list = listOf(value);
  if (list === undefined)
    return called === undefined ? NOTHING : lineOf(called);
  return list.length === 0
    ? NOTHING
    : `${list.length} · ${list.map((one) => lineOf(one).replace(/\.$/, "")).join(", ")}`;
}

/** Each with a key of its own: two of a list may say the same. */
function keyed(list: readonly Json[]) {
  const seen = new Map<string, number>();
  return list.map((value) => {
    const text = JSON.stringify(value);
    const before = seen.get(text) ?? 0;
    seen.set(text, before + 1);
    return { key: `${text}/${before}`, value };
  });
}

const Words = ({ text }: { readonly text: string }) => (
  <AgentText>
    <Markdown inCard text={text} />
  </AgentText>
);

/** All of a value, in words. */
function Whole({ value }: { readonly value: Json }): ReactNode {
  const plain = plainOf(value);
  if (plain !== undefined) return <Words text={plain} />;
  const list = listOf(value);
  if (list !== undefined)
    return (
      <QuestionList
        items={keyed(list).map(({ key, value: one }) => ({
          key,
          text: <Whole value={one} />,
        }))}
      />
    );
  return fieldsOf(value).map(([name, one], at) => {
    const words = plainOf(one);
    // What a thing is called stands by itself; what is said of it, with the name of that.
    if (at === 0 && words !== undefined)
      return <Words key={name} text={words} />;
    return (
      <div key={name}>
        {labelOf(name)}:{" "}
        {words === undefined ? (
          <Whole value={one} />
        ) : (
          <MarkdownLine text={words} />
        )}
      </div>
    );
  });
}

/** Words that are never cut on their line have nothing more to say. */
const isShort = (line: string) => line.length <= 24;

function GivenRow(props: { readonly label: string; readonly value: Json }) {
  const { label, value } = props;
  const line = lineOf(value);
  const plain = plainOf(value) ?? (line === NOTHING ? NOTHING : undefined);
  return (
    <QuestionRow label={label} text={<MarkdownLine text={line} />}>
      {plain !== undefined && isShort(plain) ? undefined : (
        <Whole value={value} />
      )}
    </QuestionRow>
  );
}

/** The JSON as the stage gave it. */
const Source = ({ text }: { readonly text: string }) => (
  <QuestionRow label="JSON">
    <AgentText>
      <pre>
        <code>{text}</code>
      </pre>
    </AgentText>
  </QuestionRow>
);

function parsed(text: string): Json | undefined {
  try {
    return AnyJson.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

export function GivenRows(props: {
  readonly presented: string;
  /** The fields other rows of the question say already. */
  readonly without?: ReadonlySet<string> | undefined;
}) {
  const text = props.presented.trim();
  const value = text === "" ? null : (parsed(text) ?? text);
  // A stage without an output gave nothing.
  if (value === null) return null;
  if (plainOf(value) !== undefined)
    return <GivenRow label="Output" value={value} />;
  const fields = Fields.safeParse(value).data;
  return (
    <>
      {fields === undefined ? (
        <GivenRow label="Output" value={value} />
      ) : (
        Object.entries(fields)
          .filter(([name]) => props.without?.has(name) !== true)
          .map(([name, one]) => (
            <GivenRow key={name} label={labelOf(name)} value={one} />
          ))
      )}
      <Source text={text} />
    </>
  );
}
