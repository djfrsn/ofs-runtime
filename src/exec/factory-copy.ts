/**
 * The runtime's own copy of the factory a task runs under: the task is built from it for its whole
 * life, whatever becomes of the files (docs/execution.md).
 *
 * The copy is the text the factory's digest is taken of, kept as a blob of the factory's store
 * (`keepFactory` in `factory-digest.ts`) and read back here. A blob's name is the SHA-256 of its
 * content, so the digest a task records is the name of its copy: nothing else has to be recorded,
 * every task of the same files shares one copy, and a copy whose content is not what its name says
 * is not used.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { EffectiveFactory, FactoryFolder } from "../model/types.js";
import {
  COPY_FORMAT,
  factoryState,
  type DigestedFactory,
} from "./factory-digest.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

/** What is looked at before a copy is used: its format, and a blueprint. The digest vouches for the rest. */
const Format = z.looseObject({ format: z.number().default(1) });
const WithBlueprint = z.looseObject({
  blueprint: z.looseObject({ root: z.looseObject({}) }),
});
const FactoryCopy = z.custom<DigestedFactory>(
  (value) => WithBlueprint.safeParse(value).success,
);

/** The text of a blob; undefined when there is none, or when it is not what its name says. */
function blobText(store: Store, digest: string): string | undefined {
  let text: string;
  try {
    text = store.readText({ sha256: digest, size: 0, blob: `blobs/${digest}` });
  } catch {
    return undefined;
  }
  const found = createHash("sha256").update(text).digest("hex");
  return found === digest ? text : undefined;
}

interface ReadCopy {
  copy?: DigestedFactory | undefined;
  otherFormat?: number;
}

/** The copy with this digest, or the format it has when this version does not read that one. */
function readCopy(store: Store, digest: string): ReadCopy {
  const text = blobText(store, digest);
  if (text === undefined) return {};
  const value: unknown = JSON.parse(text);
  const format = Format.safeParse(value).data?.format;
  if (format !== undefined && format !== COPY_FORMAT)
    return { otherFormat: format };
  return { copy: FactoryCopy.safeParse(value).data };
}

/**
 * The copy with this digest; undefined when the store has none this version can read (a task last
 * run by a version that kept no copies, or by one with another format).
 */
export function factoryCopy(
  store: Store,
  digest: string,
): DigestedFactory | undefined {
  return readCopy(store, digest).copy;
}

/** The task cannot go on: the runtime has no copy of its factory that it can use. Says what to do. */
export class FactoryCopyError extends Error {}

/** The kept files of the factory's folder with their contents; undefined when one is gone. */
function folderFrom(
  store: Store,
  { files, ...rest }: NonNullable<DigestedFactory["folder"]>,
): FactoryFolder | undefined {
  const out: FactoryFolder = { ...rest, files: [] };
  for (const file of files) {
    const base64 = blobText(store, file.sha256);
    if (base64 === undefined) return undefined;
    out.files.push({ ...file, base64 });
  }
  return out;
}

/** Whether only the steps after its end can be left of a task: it is not cancelled or moved any more. */
function hasEnded(store: Store, taskId: string): boolean {
  const status = store.getTask(taskId)?.status;
  return status !== undefined && TERMINAL_STATUSES.includes(status);
}

/** The factory a task runs under, and the digest of it. */
export interface TaskFactory {
  digest: string;
  factory: EffectiveFactory;
}

/**
 * The factory the task runs under, from its copy, with the digest of it. `root` is the registered
 * folder. The raw tree is not in a copy, but for the scorers and their defaults: no step of a task
 * reads the rest.
 * Throws a `FactoryCopyError` when there is no copy this version can read.
 */
export function taskFactory(
  store: Store,
  taskId: string,
  root: string,
): TaskFactory {
  const { digest } = factoryState(store, taskId);
  const ended = hasEnded(store, taskId);
  const { copy, otherFormat } =
    digest === undefined ? {} : readCopy(store, digest);
  if (otherFormat !== undefined)
    throw new FactoryCopyError(
      `task ${taskId} cannot go on: this version of ofs cannot read the copy of the factory's files the task started with (format ${otherFormat}, and it reads ${COPY_FORMAT}); run the task with the version of ofs that started it${ended ? "" : `, or move it to the present files with: ofs accept ${taskId}`}`,
    );
  const folder = copy?.folder && folderFrom(store, copy.folder);
  if (
    digest === undefined ||
    copy?.blueprint === undefined ||
    (copy.folder !== undefined && folder === undefined)
  )
    throw new FactoryCopyError(
      `task ${taskId} cannot go on: the runtime has no usable copy of the factory's files the task started with; ${ended ? "do the steps left after its end by hand" : `cancel it with: ofs cancel ${taskId} and run the request again`}`,
    );
  const { description, blueprint, components, scorers, scorerDefaults } = copy;
  const factory: EffectiveFactory = {
    root,
    name: copy.name,
    repositories: copy.repositories,
    codeForges: copy.codeForges,
    foreman: copy.foreman,
    workers: copy.workers,
    blueprint,
    ext: copy.ext,
    components: components.map((c) => ({ ...c, source: "the task's copy" })),
    loaded: {
      root,
      factory: {
        file: "factory.yaml",
        data: scorerDefaults === undefined ? {} : { scorerDefaults },
      },
      workers: {},
      automations: {},
      runners: {},
      webhooks: {},
      scorers: Object.fromEntries(
        Object.entries(scorers).map(([slug, scorer]) => [
          slug,
          { file: `scorers/${slug}/scorer.md`, ...scorer },
        ]),
      ),
      benchmarks: {},
      skillFiles: [],
    },
  };
  if (description !== undefined) factory.description = description;
  if (folder !== undefined) factory.folder = folder;
  return { digest, factory };
}
