/** What the words of an event's row are made of (`event-words.ts`): the row, and how its parts are read and said. */
import type { ActivityTone, Word } from "../../kit/activity.tsx";
import { tokensText } from "../../kit/format.ts";
import { modelName } from "../../kit/model-name.ts";
import type { RecordIconName } from "../../kit/record-icon.tsx";
import type { ListedEventData } from "./depth-reads.ts";
import { z } from "zod";
import { durationText } from "./words.ts";

/** A text of an event that is asked for when a person wants it. */
export interface EventText {
  /** What the button says before the size: `Show prompt`. */
  readonly label: string;
  /** Where in the event it is: `payload.prompt`. */
  readonly path: string;
  readonly size?: number | undefined;
}

export interface EventRow {
  readonly icon: RecordIconName;
  readonly tone: ActivityTone;
  readonly hue?: string | undefined;
  readonly words: readonly Word[];
  /** The first words of what was said, under the row. */
  readonly quote?: string | undefined;
  readonly texts?: readonly EventText[];
}

const Fields = z.record(z.string(), z.unknown());
const Text = z.string().min(1);
const Count = z.number();
const Items = z.array(z.unknown());

/** What an event carries, as the log holds it: each kind reads the fields it knows. */
export type Payload = Readonly<z.infer<typeof Fields>>;

const NOTHING: Payload = {};

export const str = (value: unknown) => Text.safeParse(value).data;
export const num = (value: unknown) => Count.safeParse(value).data;
export const obj = (value: unknown): Payload =>
  Fields.safeParse(value).data ?? NOTHING;
export const list = (value: unknown): readonly unknown[] =>
  Items.safeParse(value).data ?? [];

/** What a row is said with: words as they are, and words with a look. */
export type Said = string | Word;

const SaidWord = z.union([
  z.string().transform((text): Word => ({ text })),
  z.custom<Word>(),
]);

/** Each part as a word of the row. */
export const worded = (...said: readonly (Said | undefined)[]): Word[] =>
  said.filter((part) => part !== undefined).map((part) => SaidWord.parse(part));

/** A commit as a row names it. */
export const shortCommit = (commit: string) => commit.slice(0, 7);

/** `412k in / 38k out`; nothing where neither was reported. */
export function usageText(
  input: number | null | undefined,
  output: number | null | undefined,
): string | undefined {
  if (input == null && output == null) return undefined;
  return `${tokensText(input ?? 0)} in / ${tokensText(output ?? 0)} out`;
}

/** `440 B`, `12 KB`, `3.4 MB`. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
}

const TextRef = z.union([
  z.string().transform((preview) => ({ size: undefined, preview })),
  z.object({
    size: z.number().optional().catch(undefined),
    preview: z.string().min(1).optional().catch(undefined),
  }),
]);

/** A text of the log as the server lists it: its size, and its first words. */
export const textRef = (value: unknown) =>
  TextRef.safeParse(value).data ?? { size: undefined, preview: undefined };

export const text = (
  label: string,
  path: string,
  value: unknown,
): EventText[] =>
  value === undefined ? [] : [{ label, path, size: textRef(value).size }];

export const quiet = (...parts: (string | undefined)[]): Word[] => {
  const said = parts.filter((part) => part !== undefined && part !== "");
  return said.length === 0 ? [] : [{ quiet: ` · ${said.join(" · ")}` }];
};

/** What an agent runs on: with its icon where both are known, else the one that is. */
export const ranOn = (
  adapter: string | undefined,
  model: string | undefined,
): Word =>
  adapter !== undefined && model !== undefined
    ? { adapter, model }
    : { code: adapter ?? (model && modelName(model)) ?? "not known" };

export const plural = (count: number, one: string) =>
  `${count.toLocaleString("en-US")} ${one}${count === 1 ? "" : "s"}`;

export const took = (ms: unknown) => {
  const value = num(ms);
  return value === undefined ? undefined : durationText(value);
};

/** What a call was, once: many agents give a command's own text as its title. */
export const callText = (
  title: string | undefined,
  command: string | undefined,
) =>
  [title === command ? undefined : title, command].filter(Boolean).join(": ") ||
  undefined;

/** How a command or a check ended: by its exit code, or that it had none. */
export const exit = (p: Payload) =>
  p["timedOut"] === true
    ? "timed out"
    : num(p["exitCode"]) === undefined
      ? undefined
      : `exit ${num(p["exitCode"])}`;

export const who = (p: Payload) =>
  [str(p["by"]), str(p["channel"]) && `via ${str(p["channel"])}`]
    .filter(Boolean)
    .join(" ");

export const plain = (
  icon: RecordIconName,
  ...words: (Said | undefined)[]
): EventRow => ({
  icon,
  tone: "plain",
  words: worded(...words),
});
export const failed = (
  icon: RecordIconName,
  ...words: (Said | undefined)[]
): EventRow => ({ ...plain(icon, ...words), tone: "fail" });
export const good = (
  icon: RecordIconName,
  ...words: (Said | undefined)[]
): EventRow => ({ ...plain(icon, ...words), tone: "ok" });

export type Say = (p: Payload, event: ListedEventData) => EventRow;

export const stageOf = ({ stage }: ListedEventData): Word =>
  stage === undefined ? { code: "a stage" } : { stage };
