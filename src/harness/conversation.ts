/**
 * Collects what is kept of a turn beside its text (`src/model/conversation.ts`): what each call was
 * given and what came back, the thinking and the to-do list. A content goes to the turn's file
 * as soon as it is whole, with its secrets replaced and cut to size, so that a long turn holds
 * none of them in memory. None of it goes to a log or to the driver's `onEvent`.
 */
import { isAbsolute, relative, sep } from "node:path";
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import type {
  CallResult,
  ConversationEntry,
  Kept,
  NewestOfTurn,
  NotKept,
  ResultSink,
} from "../model/conversation.js";
import { isObject, isString } from "../load/json.js";
import { cutText } from "./cut-text.js";
import { LiveTail } from "./live-tail.js";
import {
  cameBack,
  type CamePart,
  type Reported,
  terminalReport,
} from "./result-content.js";
import { namesSecretFile } from "./secret-command.js";
import {
  type Env,
  hider,
  isSecretFile,
  withoutSecretMatches,
} from "./secret-text.js";
import { type Moment, type Said, TurnThoughts } from "./thoughts.js";
import {
  parentCallId,
  searchedFile,
  statedCommand,
  type ToolInfo,
  toolPaths,
} from "./tool-call.js";

/** The largest picture that is kept. */
const LARGEST_PICTURE = 2_000_000;

/** What a call is given holds no content of a file for these kinds, only its name. */
const ONLY_NAMES = new Set(["read", "search"]);

/** Whether a path is a secret file, or a pattern for some: `.env.*` as it is, `.env*` without its end. */
const isSecretPath = (path: string): boolean =>
  isSecretFile(path) || isSecretFile(path.replace(/\*+$/, ""));

/** What the collector reads and writes of its turn. */
interface ConversationOptions {
  sink: ResultSink;
  /** The task's workspace. */
  cwd: string;
  /** Takes the turn's secrets out of a text (`hider`). */
  hide: (text: string) => string;
  /** The agent sends a summary of its thinking (`AdapterConfig.thinking`). */
  summary: boolean;
}

type CallEntry = Extract<ConversationEntry, { type: "call" }>;

interface Call {
  entry: CallEntry;
  kind: string;
  ended: boolean;
  /** It named a secret file. Once true it stays so. */
  secret: boolean;
  /** What was reported and is not written yet. */
  input?: unknown;
  came?: Reported;
  /** The change it showed before its end. */
  shown?: Reported["content"];
  /** What its command's terminal said, piece by piece, and is not written yet. */
  terminal?: { wrote: string[]; exitCode?: number };
  /** The end of that, while the call runs. */
  tail?: LiveTail;
}

type Plan = Extract<SessionUpdate, { sessionUpdate: "plan" }>["entries"];

export class TurnConversation {
  private readonly options: ConversationOptions;
  private readonly entries: ConversationEntry[] = [];
  private readonly calls = new Map<string, Call>();
  private readonly thoughts: TurnThoughts;
  /** The to-do list last written, by the helper it is of. */
  private readonly lists = new Map<string | undefined, string>();
  private ids = 0;

  constructor(options: ConversationOptions) {
    this.options = options;
    this.thoughts = new TurnThoughts({
      hide: options.hide,
      summary: options.summary,
      said: (moment) => this.base(moment),
      calls: () => this.calls.size,
      keep: (thought, text) =>
        this.entries.push({
          type: "thinking",
          ...thought,
          text: this.text(text),
        }),
    });
  }

  // --- what the agent reports ------------------------------------------------

  /** The turn began; whether that is something new for `newest`. */
  begins(at: string): boolean {
    return this.thoughts.begins(at);
  }

  /** An update of the turn that is not of a call; whether it has something new for `newest`. */
  hear(update: SessionUpdate, at: string): boolean {
    const moment = { at, parent: parentCallId(update) };
    if (update.sessionUpdate === "agent_message_chunk") {
      // The agent went on to its answer: its thought is whole.
      if (update.content.type !== "text" || update.content.text.trim() === "")
        return false;
      return this.thoughts.speaks(at);
    }
    if (update.sessionUpdate === "agent_thought_chunk") {
      if (update.content.type !== "text") return false;
      const { messageId, content } = update;
      this.thoughts.add(content.text, moment, messageId ?? undefined);
      return true;
    }
    if (update.sessionUpdate === "plan")
      return this.todo(update.entries, moment);
    return (
      update.sessionUpdate === "plan_update" &&
      update.plan.type === "items" &&
      this.todo(update.plan.entries, moment)
    );
  }

  /** Whether a call of the turn has not ended. */
  private works(): boolean {
    return [...this.calls.values()].some(({ ended }) => !ended);
  }

  /** Whether a thought ended by it. */
  private todo(plan: Plan, moment: Moment): boolean {
    const ended = this.thoughts.end(moment.at);
    if (!this.works()) this.thoughts.idles(moment.at);
    const list = JSON.stringify(
      plan.map(({ content, status, priority }) => ({
        content: this.options.hide(content),
        status,
        priority,
      })),
    );
    if ((this.lists.get(moment.parent) ?? "[]") === list) return ended;
    this.lists.set(moment.parent, list);
    this.entries.push({
      type: "todo",
      ...this.base(moment),
      list: this.text(list),
    });
    return ended;
  }

  /** One report of a call; whether it has something new for `newest`. */
  call(id: string, tool: ToolInfo, at: string): boolean {
    const thought = this.thoughts.end(at);
    const moment = { at, parent: parentCallId(tool) };
    const call = this.calls.get(id) ?? this.begin(id, moment);
    this.hearTerminal(call, tool);
    const ended = call.ended;
    call.ended ||= tool.status === "completed" || tool.status === "failed";
    if (!call.ended) this.thoughts.works();
    else if (!ended && !this.works()) this.thoughts.idles(at);
    if (tool.kind) call.kind = tool.kind;
    // A helper may be named only by a later report.
    if (call.entry.of === undefined) Object.assign(call.entry, this.of(moment));
    if (tool.rawInput !== undefined) call.input = tool.rawInput;
    this.noteFiles(call, tool);
    this.hearResult(call, tool);
    if (call.ended) this.write(call);
    return (
      thought || (!call.ended && terminalReport(tool)?.wrote !== undefined)
    );
  }

  /** What the calls that have not ended wrote last, and the newest thoughts. */
  newest(): NewestOfTurn {
    const output = new Map<number, string>();
    for (const { entry, ended, secret, tail } of this.calls.values()) {
      if (ended || secret) continue;
      const text = tail?.newest((one) =>
        withoutSecretMatches(this.options.hide(one)),
      );
      if (text !== undefined) output.set(entry.n, text);
    }
    return { output, thoughts: this.thoughts.newest() };
  }

  /**
   * What a call shows before its end is what it is about to do. Of that a change is what came back
   * when the call succeeds and its end has no content of its own: in ACP a report without content
   * leaves what was there.
   */
  private hearResult(call: Call, tool: ToolInfo): void {
    if (!call.ended) {
      const changes = tool.content?.filter(({ type }) => type === "diff");
      if (changes !== undefined && changes.length > 0) call.shown = changes;
      return;
    }
    const content =
      tool.content ?? (tool.status === "completed" ? call.shown : undefined);
    delete call.shown;
    if (content == null && call.entry.result.kind !== "nothing") return;
    if (content != null || tool.rawOutput !== undefined)
      call.came = { content, rawOutput: tool.rawOutput };
  }

  /**
   * Unlike `content`, what a terminal wrote comes in pieces, and is what came back also when the
   * call does not end. Its secrets can be found only in the whole, so the pieces wait for it.
   */
  private hearTerminal(call: Call, tool: ToolInfo): void {
    const said = terminalReport(tool);
    // A piece after the end would take the place of the whole.
    if (
      said === undefined ||
      (call.ended && call.entry.result.parts.length > 0)
    )
      return;
    call.terminal ??= { wrote: [] };
    if (said.wrote !== undefined) {
      call.terminal.wrote.push(said.wrote);
      call.tail ??= new LiveTail();
      call.tail.add(said.wrote);
    }
    if (said.exitCode !== undefined) call.terminal.exitCode = said.exitCode;
  }

  /** Everything so far, in the order it happened. Nothing more is reported after it. */
  result(): ConversationEntry[] {
    this.thoughts.end();
    for (const call of this.calls.values()) {
      this.write(call);
    }
    return this.entries;
  }

  // --- a call ----------------------------------------------------------------

  private begin(id: string, moment: Moment): Call {
    const entry: CallEntry = {
      type: "call",
      ...this.base(moment),
      n: this.calls.size + 1,
      result: { kind: "nothing", parts: [] },
    };
    this.entries.push(entry);
    const call: Call = { entry, kind: "other", ended: false, secret: false };
    this.calls.set(id, call);
    return call;
  }

  /** The files the report names, and whether one of them is secret. */
  private noteFiles(call: Call, tool: ToolInfo): void {
    if (tool.locations && tool.locations.length > 0)
      call.entry.locations = tool.locations.map(({ path, line }) => ({
        path: this.place(path),
        ...(line != null && { line }),
      }));
    const changed = (tool.content ?? []).flatMap((item) =>
      item.type === "diff" ? [item.path] : [],
    );
    const command =
      statedCommand(tool) ??
      (call.kind === "execute" ? (tool.title ?? undefined) : undefined);
    const searched =
      call.kind === "search" && !call.input && !call.entry.input
        ? searchedFile(tool)
        : undefined;
    if (
      // The words of a command are judged as such, not as the paths of a tool.
      [...toolPaths({ ...tool, kind: "other" }), ...changed].some(
        isSecretPath,
      ) ||
      (command !== undefined && namesSecretFile(command)) ||
      (searched !== undefined && isSecretPath(searched))
    )
      this.makeSecret(call);
  }

  /** What was written of the call before a secret file was named is taken back. */
  private makeSecret(call: Call): void {
    if (call.secret) return;
    call.secret = true;
    const { input, result } = call.entry;
    const written = ONLY_NAMES.has(call.kind)
      ? result.parts
      : [...(input === undefined ? [] : [input]), ...result.parts];
    for (const kept of written) this.takeBack(kept, "secret-file");
  }

  private takeBack(kept: Kept, notKept: NotKept): void {
    if (kept.place !== undefined) this.options.sink.blank(kept.place);
    delete kept.place;
    delete kept.left;
    kept.notKept = notKept;
  }

  /** Writes what was reported of the call since it was last written. */
  private write(call: Call): void {
    const { entry, input, terminal, kind } = call;
    const came = terminal
      ? { ...call.came, ...terminal, wrote: terminal.wrote.join("") }
      : call.came;
    delete call.input;
    delete call.came;
    delete call.terminal;
    delete call.tail;
    const given = input == null ? "{}" : this.json(input);
    if (given !== "{}") {
      if (entry.input?.place !== undefined)
        this.options.sink.blank(entry.input.place);
      entry.input =
        call.secret && !ONLY_NAMES.has(kind)
          ? this.secret(given)
          : this.text(given);
    }
    if (came === undefined) return;
    const result = this.resultOf(call, came);
    // An empty report after the result (a hook's) does not undo it.
    if (result.kind === "nothing" && entry.result.kind !== "nothing") return;
    for (const { place } of entry.result.parts)
      if (place !== undefined) this.options.sink.blank(place);
    entry.result = {
      ...(entry.result.exitCode !== undefined && {
        exitCode: entry.result.exitCode,
      }),
      ...result,
    };
  }

  private resultOf(call: Call, reported: Reported): CallResult {
    const { kind, exitCode, parts, changes } = cameBack(call.kind, reported);
    const came = parts.map((part) => this.part(part, call.secret));
    if (changes.length > 0) {
      // The secrets of each text are replaced in it: the JSON of them is not searched again.
      const text = this.json(
        changes.map((c) => ({ ...c, path: this.place(c.path) })),
      );
      came.unshift(call.secret ? this.secret(text) : this.text(text));
    }
    return {
      kind,
      ...(exitCode !== undefined && { exitCode }),
      parts: came,
    };
  }

  private part(part: CamePart, secret: boolean): Kept {
    if ("text" in part) {
      const text = withoutSecretMatches(this.options.hide(part.text));
      return secret ? this.secret(text) : this.text(text);
    }
    const { picture, mime } = part;
    const of = { ...this.sized(picture.length), mime };
    if (secret) return { ...of, notKept: "secret-file" };
    return picture.length > LARGEST_PICTURE
      ? { ...of, notKept: "too-large" }
      : this.put(of, picture);
  }

  // --- contents --------------------------------------------------------------

  private sized(size: number): Kept {
    this.ids += 1;
    return { id: this.ids, size };
  }

  private secret(text: string): Kept {
    return { ...this.sized(Buffer.byteLength(text)), notKept: "secret-file" };
  }

  /** Keeps a text whose secrets are replaced already: cut before that, half of one could stay. */
  private text(text: string): Kept {
    const { content, left } = cutText(text);
    const kept = this.sized(Buffer.byteLength(text));
    if (left !== undefined) kept.left = left;
    return this.put(kept, content);
  }

  private put(kept: Kept, content: Buffer): Kept {
    const place = this.options.sink.put(content);
    return place === undefined
      ? { ...kept, notKept: "not-written" }
      : { ...kept, place };
  }

  /** A value as JSON, the secrets replaced in each of its texts by itself, so that it stays JSON. */
  private json(value: unknown): string {
    const { hide } = this.options;
    return JSON.stringify(value, (_, one) => {
      if (isString(one)) return hide(one);
      return isObject(one)
        ? Object.fromEntries(
            Object.entries(one).map(([key, of]) => [hide(key), of]),
          )
        : one;
    });
  }

  private place(path: string): string {
    if (!isAbsolute(path)) return path;
    const inside = relative(this.options.cwd, path);
    return inside === "" || inside.startsWith("..") || isAbsolute(inside)
      ? path
      : inside.split(sep).join("/");
  }

  private of({ parent }: Moment): Pick<ConversationEntry, "of"> {
    const n =
      parent === undefined ? undefined : this.calls.get(parent)?.entry.n;
    return n === undefined ? {} : { of: n };
  }

  private base(moment: Moment): Said {
    return { at: moment.at, ...this.of(moment) };
  }
}

/** The collector of a turn, when its request says where to put what came back. */
export const conversationOf = (
  sink: ResultSink | undefined,
  cwd: string,
  // The runtime's own too: what the agent is not given can still be in a file it reads.
  runtimeEnv: Env,
  adapter: { env: Env; thinking?: "summary" },
): TurnConversation | undefined =>
  sink &&
  new TurnConversation({
    sink,
    cwd,
    hide: hider(runtimeEnv, adapter.env),
    summary: adapter.thinking === "summary",
  });
