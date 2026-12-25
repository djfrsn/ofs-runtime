/**
 * What the pages read of `/api/contributions` (`src/ui/server/api/contributions-types.ts` has its
 * answer): the plugins of the machine and what each adds to the pages of one factory. One address,
 * asked for as narrowly as the place that shows it: the list of plugins and views for the frame, and
 * the bodies only where they are drawn. Every request is a GET. A view's body is not read here:
 * `slots.tsx` checks it with the schema the server checked it with, and draws nothing else.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../data/reads.ts";

const Tone = z.enum(["neutral", "good", "warning", "bad", "pending"]);
const Attach = z.enum(["task", "factory", "page"]);

const Delivery = z.object({
  state: z.enum(["none", "working", "retrying", "paused"]),
  delivered: z.number(),
  failures: z.number(),
  lastAt: z.string().optional(),
  lastMs: z.number().optional(),
  pausedAt: z.string().optional(),
  retryAt: z.string().optional(),
  skipped: z
    .object({
      count: z.number(),
      last: z.object({
        type: z.string(),
        at: z.string(),
        reason: z.string().optional(),
      }),
    })
    .optional(),
});

const Plugin = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  source: z.enum(["installed", "linked"]),
  asks: z.array(z.string()),
  subscribes: z.array(
    z.object({
      type: z.string(),
      version: z.number(),
      experimental: z.boolean(),
    }),
  ),
  /** None said by an older server, which has no act that would enable a plugin either. */
  credentials: z.array(z.string()).default([]),
  /** What it is not started without and has no valid value for, each with the command that sets it. */
  missing: z
    .array(
      z.object({
        kind: z.enum(["setting", "credential"]),
        name: z.string(),
        command: z.string(),
      }),
    )
    .default([]),
  elsewhere: z.number(),
  enabled: z
    .object({
      since: z.string(),
      permissions: z.array(z.string()),
      asksMore: z.boolean(),
      delivery: Delivery,
      declares: z.array(
        z.object({ id: z.string(), attach: Attach, title: z.string() }),
      ),
      /** The groups of its measures: each is a tab of Metrics. */
      groups: z.array(z.string()).optional(),
    })
    .optional(),
});

const View = z.object({
  plugin: z.string(),
  id: z.string(),
  attach: Attach,
  title: z.string(),
  task: z.string().optional(),
  state: z.enum(["fresh", "stale", "unavailable", "refused"]),
  at: z.string().optional(),
  /** As the server's check returned it. `slots.tsx` checks it again before it is drawn. */
  view: z.unknown().optional(),
  missing: z.array(z.string()).optional(),
  problems: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional(),
});

const Summary = z.object({
  plugin: z.string(),
  id: z.string(),
  task: z.string(),
  status: z.object({ tone: Tone, word: z.string() }),
  statistics: z.array(
    z.object({
      label: z.string(),
      value: z.number().nullable(),
      unit: z.string().optional(),
    }),
  ),
});

const Observation = z.object({
  plugin: z.string(),
  gone: z.boolean(),
  id: z.string(),
  time: z.string(),
  kind: z.string(),
  status: Tone,
  text: z.string(),
  link: z
    .union([
      z.object({ kind: z.literal("outside"), url: z.string() }),
      z.object({ kind: z.literal("inside"), path: z.string() }),
    ])
    .optional(),
});

/** The one line of a view: read by itself, so that a place which draws only lines loads no renderer. */
const Line = z.object({
  summary: z
    .object({
      status: z.object({ tone: Tone, word: z.string() }),
      statistics: z
        .array(
          z.object({
            label: z.string(),
            value: z.number().nullable(),
            unit: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

/** What a view says in one line; nothing for one without a summary, or one that is not drawn. */
export function lineOf(entry: ViewEntry) {
  if (entry.state === "refused" || entry.state === "unavailable")
    return undefined;
  const read = Line.safeParse(entry.view);
  return read.success ? read.data.summary : undefined;
}

/** As the server gives it; what a newer server adds is left unread. */
const Contributions = z.object({
  version: z.number(),
  now: z.string(),
  plugins: z.array(Plugin),
  views: z.array(View),
  summaries: z.array(Summary),
  observations: z.array(Observation),
  kept: z.array(z.object({ plugin: z.string(), records: z.number() })),
  failed: z.array(z.string()),
  left: z.object({ views: z.number(), observations: z.number() }),
});

export type ContributionsData = z.infer<typeof Contributions>;
export type PluginData = z.infer<typeof Plugin>;
export type DeliveryData = z.infer<typeof Delivery>;
export type ViewEntry = z.infer<typeof View>;
export type SummaryData = z.infer<typeof Summary>;
export type ObservationData = z.infer<typeof Observation>;

/** What of a factory's contributions a place shows. */
export type Part =
  /** The plugins, and the views of the factory and its pages without their bodies. */
  | { readonly kind: "list" }
  /** The views of the factory, or those that are pages, with their bodies. */
  | { readonly kind: "bodies"; readonly of: "factory" | "page" }
  /** The views of one task with their bodies, and what plugins observed of it. */
  | { readonly kind: "task"; readonly task: string }
  /** One line of each task's views. */
  | { readonly kind: "summaries" };

function more(part: Part): string {
  switch (part.kind) {
    case "list":
      return "";
    case "bodies":
      return `&bodies=${part.of}`;
    case "task":
      return `&task=${encodeURIComponent(part.task)}`;
    case "summaries":
      return "&summaries=tasks";
  }
}

export const contributionsPath = (factory: string, part: Part) =>
  `/api/contributions?factory=${encodeURIComponent(factory)}${more(part)}`;

/**
 * One part of what plugins add to a factory. It follows the plugins' records of the factory, which
 * the live stream announces, and the factory's tasks: a plugin answers after an event, so the
 * records come a moment later than the event does.
 */
export const contributionsQuery = (ask: Ask, factory: string, part: Part) =>
  queryOptions({
    queryKey: ["contributions", factory, part],
    queryFn: async (): Promise<ContributionsData> => {
      const path = contributionsPath(factory, part);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Contributions.parse(await reply.json());
    },
    meta: { follows: [{ factory, kind: "plugins" }] },
    // A page never waits for this, and what cannot be read is not asked for again and again.
    retry: false,
  });

/** Whether any plugin adds anything to the factory: without one no place asks for more. */
export const contributes = (list: ContributionsData | undefined): boolean =>
  list !== undefined &&
  (list.plugins.some(({ enabled }) => enabled !== undefined) ||
    list.kept.length > 0);
