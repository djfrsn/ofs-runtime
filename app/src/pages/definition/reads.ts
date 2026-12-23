/**
 * What the Factory definition page reads: the factory's own files by their names
 * (`/api/factory/<id>/files`), the text of the one that is open (`/api/factory/<id>/file`), and
 * what the map finds wrong with them (`/api/factory/<id>`, its `diagnostics`). A schema names only
 * the fields that are used here.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

const Files = z.object({
  /** The server's clock when it read the files. */
  now: z.string(),
  factory: z.object({ id: z.string(), name: z.string() }),
  files: z.array(
    z.object({ name: z.string(), kind: z.string(), bytes: z.number() }),
  ),
  /** Why there are none: the factory's folder cannot be read. */
  problem: z.string().optional(),
});

const File = z.object({
  name: z.string(),
  lines: z.number(),
  text: z.string(),
});

const FactoryMap = z.object({
  blueprint: z
    .object({ stages: z.array(z.object({ name: z.string() })) })
    .optional(),
  workers: z.array(z.object({ id: z.string() })),
  diagnostics: z.array(
    z.object({
      code: z.string(),
      severity: z.string(),
      message: z.string(),
      file: z.string().optional(),
      pointer: z.string().optional(),
    }),
  ),
});

export type FilesData = z.infer<typeof Files>;
export type MapData = z.infer<typeof FactoryMap>;

/** A file the server does not show, with what it said of it. */
export class Refused extends Error {
  readonly status: number;
  constructor(status: number, said: string) {
    super(said);
    this.status = status;
  }
}

async function read<T>(
  ask: Ask,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const reply = await ask(path);
  if (!reply.ok) {
    const said = z
      .object({ error: z.string() })
      .safeParse(await reply.json().catch(() => null));
    throw new Refused(
      reply.status,
      said.success ? said.data.error : `${path} answered ${reply.status}`,
    );
  }
  return schema.parse(await reply.json());
}

const pathOf = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}`;

/** The factory's files change without an event: they are read again when the page is opened. */
export const filesQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["definition", factory, "files"],
    queryFn: () => read(ask, `${pathOf(factory)}/files`, Files),
  });

export const fileQuery = (ask: Ask, factory: string, name: string) =>
  queryOptions({
    queryKey: ["definition", factory, "file", name],
    queryFn: () =>
      read(
        ask,
        `${pathOf(factory)}/file?name=${encodeURIComponent(name)}`,
        File,
      ),
    // A file that is refused is refused again: asking once more says nothing new.
    retry: false,
  });

export const mapQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["definition", factory],
    queryFn: () => read(ask, pathOf(factory), FactoryMap),
  });
