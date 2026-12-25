/**
 * What the label walk reads and sends: `/api/label-walk` for the sample that is next, and
 * `POST /api/act/label` for the person's label. The read is asked when the walk opens and after
 * each label, never because something else happened: a sample does not change under the reader.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  LABEL_PATH,
  type LabelBody,
  Labelled,
} from "../../../../src/app/act-label.ts";
import { type Acting, sendAct } from "../../data/acts.ts";
import type { Ask } from "../../data/reads.ts";
import { Agreement } from "./reads.ts";

const Sample = z.object({
  key: z.string(),
  target: z.string(),
  title: z.string(),
  evidence: z.string(),
  checks: z.array(
    z.object({ name: z.string(), command: z.string(), passed: z.boolean() }),
  ),
});

const Walk = z.object({
  scorer: z.object({
    slug: z.string(),
    name: z.string(),
    description: z.string().optional(),
    labels: z.array(
      z.object({ value: z.string(), description: z.string().optional() }),
    ),
    minSamples: z.number(),
    minAgreement: z.number(),
  }),
  samples: z.number(),
  labelled: z.number(),
  of: z.number(),
  todo: z.array(z.string()),
  /** Once the walk is over: samples outside it, any of which may be labelled too. */
  later: z.array(z.string()),
  sample: Sample.optional(),
  validated: z.boolean().optional(),
  /** Why the scorer is not validated. */
  reason: z.string().optional(),
  agreement: Agreement.optional(),
});

export type WalkData = z.infer<typeof Walk>;
export type SampleData = z.infer<typeof Sample>;
export type LabelledData = z.infer<typeof Labelled>;
export type ComparedData = NonNullable<LabelledData["verdicts"]>[number];

export const walkPath = (factory: string, scorer: string, key?: string) =>
  `/api/label-walk?factory=${encodeURIComponent(factory)}&scorer=${encodeURIComponent(scorer)}${key === undefined ? "" : `&key=${encodeURIComponent(key)}`}`;

/** What the server said of a walk it cannot give: the scorer or the factory is not there. */
export class NoWalk extends Error {}

/** The walk of one scorer, with the sample `key` names (the next one without it). */
export const walkQuery = (
  ask: Ask,
  factory: string,
  scorer: string,
  key?: string,
) =>
  queryOptions({
    queryKey: ["label-walk", factory, scorer, key ?? ""],
    queryFn: async (): Promise<WalkData> => {
      const path = walkPath(factory, scorer, key);
      const reply = await ask(path);
      if (reply.status === 404 || reply.status === 409) {
        const said = z
          .object({ error: z.string() })
          .safeParse(await reply.json().catch(() => null));
        throw new NoWalk(
          said.success
            ? said.data.error
            : `the server answered ${reply.status}`,
        );
      }
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Walk.parse(await reply.json());
    },
    retry: false,
  });

/** Sends one label; the answer to the last one is the first place the judge's verdicts are said. */
export const sendLabel = (acting: Acting, body: LabelBody) =>
  sendAct(acting, { path: LABEL_PATH, body, said: Labelled });
