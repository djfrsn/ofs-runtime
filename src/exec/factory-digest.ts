/**
 * The factory a task runs under (docs/execution.md, "The factory a task runs under").
 *
 * `task.created` records a digest of the resolved factory, and the text the digest is taken of is
 * kept as a blob of the factory's store (`keepFactory`). A task is built from that copy for its
 * whole life (`factory-copy.ts` reads it back), so an edit of the files reaches new tasks only.
 * `ofs accept` moves a task to the present files on purpose (`factory.accepted`).
 *
 * Everything here is read from the log, never from a table row.
 */
import { createHash } from "node:crypto";
import type {
  EffectiveFactory,
  FactoryFolder,
  Json,
  LoadedMarkdownFile,
  ResolvedComponent,
} from "../model/types.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import type { Store } from "./store.js";
import type { StateDefinition } from "./task-states.js";

/** How many hex characters of a digest a person is shown. */
const SHORT = 12;

export const shortDigest = (digest: string): string => digest.slice(0, SHORT);

/**
 * `value` as JSON with the keys of every object sorted and no whitespace: the same data always
 * gives the same text, whatever order its keys were written in. Arrays keep their order.
 * `undefined` members are left out, as `JSON.stringify` does.
 */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    // A value that is not a plain object (a string, a number, null, an array) is written as it is.
    if (!(inner instanceof Object) || Array.isArray(inner)) return inner;
    return Object.fromEntries(
      Object.entries(inner).toSorted(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    );
  });
}

/**
 * The format of the copy, written in it as `format`. Raise it when a copy written before could not
 * be read as it was meant; a copy from before it was written counts as 1.
 */
export const COPY_FORMAT = 1;

/** The part of a factory its digest covers. */
export type DigestedFactory = Pick<
  EffectiveFactory,
  "name" | "repositories" | "codeForges" | "foreman" | "workers" | "ext"
> & {
  description: string | undefined;
  blueprint: EffectiveFactory["blueprint"] | undefined;
  components: Pick<ResolvedComponent, "kind" | "ref" | "version">[];
  scorers: Record<string, Pick<LoadedMarkdownFile, "data" | "body">>;
  /** What a scorer takes that its own file does not say, its model among them. */
  scorerDefaults?: Json | undefined;
  format?: number;
  /** The files of the factory's folder, when a command names it: the content is a blob each. */
  folder?:
    | (Omit<FactoryFolder, "files"> & {
        files: Omit<FactoryFolder["files"][number], "base64">[];
      })
    | undefined;
};

/**
 * What the digest covers: the resolved factory without its folder on this machine (`root`) and
 * without the raw tree it was read from (`loaded`), plus the scorer files and `scorerDefaults`,
 * which judge the task. See docs/execution.md for what is in it and what is not.
 */
export function digestedPart(factory: EffectiveFactory): DigestedFactory {
  // By slug, as an object: the canonical form sorts its keys, whatever order the folder was read in.
  const scorers = Object.fromEntries(
    Object.entries(factory.loaded.scorers).map(([slug, file]) => [
      slug,
      { data: file.data, body: file.body },
    ]),
  );
  const { folder } = factory;
  return {
    format: COPY_FORMAT,
    folder: folder && {
      ...folder,
      files: folder.files.map(({ base64: _content, ...file }) => file),
    },
    name: factory.name,
    description: factory.description,
    repositories: factory.repositories,
    codeForges: factory.codeForges,
    foreman: factory.foreman,
    workers: factory.workers,
    blueprint: factory.blueprint,
    ext: factory.ext,
    components: factory.components.map((c) => ({
      kind: c.kind,
      ref: c.ref,
      version: c.version,
    })),
    scorers,
    scorerDefaults: factory.loaded.factory.data["scorerDefaults"],
  };
}

/** The canonical JSON of the factory's digested part: the text its digest is taken of. */
function digestText(factory: EffectiveFactory): string {
  return canonicalJson(digestedPart(factory));
}

/** The SHA-256 of the factory's `digestText`, in hex. */
export function factoryDigest(factory: EffectiveFactory): string {
  return createHash("sha256").update(digestText(factory)).digest("hex");
}

/**
 * Keeps a copy of `factory` in its store, once per digest, and returns the digest. It is here and
 * not in `factory-copy.ts`, which reads it back, so that a command loads that module only when it
 * needs one.
 */
export function keepFactory(store: Store, factory: EffectiveFactory): string {
  for (const { base64 } of factory.folder?.files ?? [])
    store.putText(base64, { blob: true, mode: 0o600 });
  return store.putText(digestText(factory), { blob: true }).sha256;
}

/** The factory a task runs under, as its log says. */
export interface FactoryState {
  /** The digest the task runs under; absent for a task created before digests were recorded. */
  digest?: string;
  /** The states that factory names for it; absent when it names none, or did not yet. */
  states?: StateDefinition[] | undefined;
}

/** The task's factory state, read from its log. */
export function factoryState(store: Store, taskId: string): FactoryState {
  const state: FactoryState = {};
  for (const event of store.eventsOf(taskId, [
    "task.created",
    "factory.digest_recorded",
    "factory.accepted",
  ])) {
    const digest =
      event.type === "task.created"
        ? event.payload.factoryDigest
        : event.payload.digest;
    if (digest !== undefined) state.digest = digest;
    if (event.type !== "factory.digest_recorded")
      state.states = event.payload.states;
  }
  return state;
}

/**
 * Where the task's factory was read from, from its `task.created` (414); undefined for a
 * task created before the source was recorded.
 */
export function factorySource(
  store: Store,
  taskId: string,
): FactorySourceRecord | undefined {
  const [created] = store.eventsOf(taskId, ["task.created"]);
  return created?.type === "task.created"
    ? created.payload.factorySource
    : undefined;
}
