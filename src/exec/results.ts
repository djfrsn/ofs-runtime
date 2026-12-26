/**
 * The files of what came back in the turns of a store's tasks (docs/events.md, "What came back in a
 * turn"): one file for each turn, in the folder `results` beside the state database. They are
 * working data: `sweepResults` removes those older than the factory's number of days, and one a
 * runner that died left behind goes the same way. The record of a turn, which says where in its file
 * each content is, is a blob of the log and stays.
 */
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import type {
  ConversationEntry,
  ConversationSummary,
  Kept,
  KeptPlace,
  ResultSink,
} from "../model/conversation.js";
import type { TurnResult } from "../model/types.js";
import type { TextRef } from "./event-payloads.js";
import { shortId } from "./ids.js";
import type { Store } from "./store.js";

const DAY_MS = 86_400_000;
const FILE = /^r-[a-z0-9]{4,32}$/;

const resultsFolder = (dir: string): string => join(dir, "results");

/** The file of one turn while it runs. It is made with the first content. */
export class ResultFile implements ResultSink {
  readonly name = shortId("r", 12);
  private readonly folder: string;
  private file: number | undefined;
  private size = 0;
  /** It was removed in the middle of the turn: nothing more goes into it. */
  private gone = false;

  constructor(store: Pick<Store, "paths">) {
    this.folder = resultsFolder(store.paths.dir);
  }

  put(content: Uint8Array): KeptPlace | undefined {
    if (this.gone) return undefined;
    try {
      const file = this.opened();
      const place = { at: this.size, bytes: content.length };
      writeWhole(file, content, place.at);
      this.size += content.length;
      return place;
    } catch {
      // A full disk costs the record this content, never the agent its turn.
      return undefined;
    }
  }

  blank({ at, bytes }: KeptPlace): void {
    if (this.gone) return;
    try {
      writeWhole(this.opened(), Buffer.alloc(bytes), at);
    } catch {
      // What cannot be taken out of the file must not stay in it.
      this.discard();
    }
  }

  /** Closes the file; its size, or undefined when what was put into it is not there any more. */
  end(): number | undefined {
    if (this.file !== undefined) closeSync(this.file);
    this.file = undefined;
    const kept = this.size === 0 || existsSync(join(this.folder, this.name));
    return kept ? this.size : undefined;
  }

  /** Removes the file: its turn ended without a record. */
  discard(): void {
    this.end();
    this.gone = true;
    rmSync(join(this.folder, this.name), { force: true });
  }

  private opened(): number {
    if (this.file !== undefined) return this.file;
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    this.file = openSync(join(this.folder, this.name), "wx", 0o600);
    return this.file;
  }
}

function writeWhole(file: number, content: Uint8Array, at: number): void {
  let done = 0;
  while (done < content.length)
    done += writeSync(file, content, done, content.length - done, at + done);
}

/** What `turn.completed` says of the conversation: a reference to its record, and what is in it. */
export type ConversationPayload = ConversationSummary & { record: TextRef };

const contentsOf = (entry: ConversationEntry): Kept[] => {
  if (entry.type === "thinking") return [entry.text];
  if (entry.type === "todo") return [entry.list];
  return [...(entry.input ? [entry.input] : []), ...entry.result.parts];
};

function lose(kept: Kept): void {
  if (kept.place === undefined) return;
  delete kept.place;
  delete kept.left;
  kept.notKept = "not-written";
}

export function conversationPayload(
  store: Store,
  file: ResultFile,
  { conversation: entries }: Pick<TurnResult, "conversation">,
): ConversationPayload | undefined {
  const bytes = file.end();
  if (entries === undefined) return undefined;
  // The file went during the turn: nothing of it was ever kept, which is not the end of its days.
  if (bytes === undefined)
    for (const kept of entries.flatMap(contentsOf)) lose(kept);
  const results: ConversationPayload["results"] = {};
  for (const entry of entries)
    if (entry.type === "call")
      results[entry.result.kind] = (results[entry.result.kind] ?? 0) + 1;
  return {
    record: store.putText(JSON.stringify(entries), { blob: true }),
    entries: entries.length,
    results,
    bytes: bytes ?? 0,
    file: file.name,
  };
}

/** Whether the file of a turn is still there. A turn of which nothing was written has none. */
export function hasResults(dir: string, name: string): boolean {
  return (
    FILE.test(name) &&
    statSync(join(resultsFolder(dir), name), { throwIfNoEntry: false }) !==
      undefined
  );
}

/** A content of a turn's file, or undefined when the file is not there any more. */
export function readKept(
  dir: string,
  name: string,
  { at, bytes }: KeptPlace,
): Buffer | undefined {
  if (!FILE.test(name)) return undefined;
  let file: number;
  try {
    file = openSync(join(resultsFolder(dir), name), "r");
  } catch {
    return undefined;
  }
  try {
    const content = Buffer.alloc(bytes);
    return readSync(file, content, 0, bytes, at) === bytes
      ? content
      : undefined;
  } finally {
    closeSync(file);
  }
}

/** The files of `dir` last written more than `days` ago. */
export function oldResults(dir: string, days: number, now: number): string[] {
  const folder = resultsFolder(dir);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .filter((name) => FILE.test(name))
    .map((name) => join(folder, name))
    .filter((file) => {
      const written = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
      return written !== undefined && now - written > days * DAY_MS;
    });
}

/** Removes them. One that cannot be removed now is found again the next time. */
export function sweepResults(dir: string, days: number, now: number): void {
  for (const file of oldResults(dir, days, now)) {
    try {
      rmSync(file, { force: true });
    } catch {
      // Held by a reader (Windows).
    }
  }
}
