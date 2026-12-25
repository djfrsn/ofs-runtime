/**
 * The answer of `GET /api/contributions?factory=<id>[&task=<task id>]` (`contributions.ts`): what
 * the plugins of this machine add to the pages of one factory, read from what the host stored and
 * never from a plugin (docs/design/contributions.md). The schema is strict and the handler parses
 * its own answer through it, so nothing reaches the page that is not named here: no folder of this
 * machine, not the text of a plugin's error, and nothing of a plugin that is not enabled but its
 * name, what it asks for and what a person has yet to set for it, or to set again.
 *
 * Every text a plugin supplied (a view's title, the words in its body, an observation's text) is
 * plain text: the page draws it as written, never as markup.
 */
import { z } from "zod";
import type { CheckedView } from "../../../app/view.js";

/** A view as `checkView` returned it: the handler sends no other. */
type Checked = Extract<CheckedView, { ok: true }>["view"];

/** The version of this answer's shape. While it is 0 it may change with any release. */
export const CONTRIBUTIONS_VERSION = 0;

/** What one answer holds at most. What is over is left out, and counted in `left`. */
export const CONTRIBUTION_LIMITS = {
  /** Views with their bodies. One is at most 64 KiB (`VIEW_LIMITS`). */
  views: 24,
  /** The bodies of all views together, as JSON. */
  viewBytes: 512 * 1024,
  /** Tasks whose views' summaries are listed, the newest. */
  summaries: 200,
  /** Observations of the task asked for, the newest. */
  observations: 200,
  /** Problems of a refused view that are written out. */
  problems: 5,
  /** Characters of a problem, and of the reason an event was skipped. */
  words: 300,
} as const;

const time = z.string();
const attach = z.enum(["task", "factory", "page"]);
const tone = z.enum(["neutral", "good", "warning", "bad", "pending"]);

/** How deliveries of events to a plugin stand for the factory. Never the text of its error. */
const delivery = z.strictObject({
  /** `none`: nothing was delivered or tried yet. `retrying` and `paused`: its last delivery failed. */
  state: z.enum(["none", "working", "retrying", "paused"]),
  delivered: z.number(),
  /** Failed deliveries since the last that worked. */
  failures: z.number(),
  /** When the last delivery was answered, and how long the plugin took. */
  lastAt: time.exactOptional(),
  lastMs: z.number().exactOptional(),
  pausedAt: time.exactOptional(),
  retryAt: time.exactOptional(),
  /** Events left out because they cannot be published: a warning, not a failure. */
  skipped: z
    .strictObject({
      count: z.number(),
      last: z.strictObject({
        type: z.string(),
        at: time,
        /** The runtime's own words; left out when they could name a folder. */
        reason: z.string().exactOptional(),
      }),
    })
    .exactOptional(),
});

const plugin = z.strictObject({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  /** A copy that was installed, or a folder under development. The folder is not named. */
  source: z.enum(["installed", "linked"]),
  /** The permissions its manifest asks for now. */
  asks: z.array(z.string()),
  /** The events its manifest subscribes to now. */
  subscribes: z.array(
    z.strictObject({
      type: z.string(),
      version: z.number(),
      experimental: z.boolean(),
    }),
  ),
  /** The names of the credentials its manifest asks for now, which it is handed when it runs. */
  credentials: z.array(z.string()),
  /** What it needs for this factory and has no valid value for: never set, or no longer fitting. */
  missing: z.array(
    z.strictObject({
      kind: z.enum(["setting", "credential"]),
      name: z.string(),
      /** The command that sets it. It holds no value. */
      command: z.string(),
    }),
  ),
  /** How many other factories it is enabled for. */
  elsewhere: z.number(),
  /** Set when it is enabled for this factory. */
  enabled: z
    .strictObject({
      since: time,
      /** What the person granted then. */
      permissions: z.array(z.string()),
      /** It now asks for more than was granted, so it is not started until it is enabled again. */
      asksMore: z.boolean(),
      delivery,
      /** The views it declared at its last start; none before its first. */
      declares: z.array(
        z.strictObject({ id: z.string(), attach, title: z.string() }),
      ),
      /** The groups of its measures, each a tab of Metrics; absent for a plugin without one. */
      groups: z.array(z.string()).exactOptional(),
    })
    .exactOptional(),
});

/**
 * One view where it attaches. `fresh` and `stale` come with the view as `checkView` returned it;
 * `stale` says the plugin's deliveries fail, so what is shown is from `at`. `unavailable` is a view
 * the plugin declared and never supplied while its deliveries fail. `refused` is one the control
 * room will not draw, with why.
 */
export const viewRow = z.strictObject({
  plugin: z.string(),
  /** `<plugin>/<name>`. */
  id: z.string(),
  attach,
  title: z.string(),
  /** For a view of a task. */
  task: z.string().exactOptional(),
  state: z.enum(["fresh", "stale", "unavailable", "refused"]),
  /** When its data was right, by the plugin's word. */
  at: time.exactOptional(),
  view: z.custom<Checked>().exactOptional(),
  /** Components it uses that this control room does not have. */
  missing: z.array(z.string()).exactOptional(),
  problems: z
    .array(z.strictObject({ path: z.string(), message: z.string() }))
    .exactOptional(),
});

/** What a task's view says of the task in one line, for where tasks are listed. */
const summary = z.strictObject({
  plugin: z.string(),
  id: z.string(),
  task: z.string(),
  status: z.strictObject({ tone, word: z.string() }),
  statistics: z.array(
    z.strictObject({
      label: z.string(),
      value: z.number().nullable(),
      unit: z.string().exactOptional(),
    }),
  ),
});

const observation = z.strictObject({
  plugin: z.string(),
  /** The plugin is no longer enabled for the factory; what it recorded is kept. */
  gone: z.boolean(),
  id: z.string(),
  time,
  kind: z.string(),
  status: tone,
  text: z.string(),
  link: z
    .union([
      z.strictObject({ kind: z.literal("outside"), url: z.string() }),
      z.strictObject({ kind: z.literal("inside"), path: z.string() }),
    ])
    .exactOptional(),
});

export const contributionsAnswer = z.strictObject({
  version: z.literal(CONTRIBUTIONS_VERSION),
  /** The version of the set of components this control room draws. */
  components: z.number(),
  now: time,
  factory: z.string(),
  /** Every plugin of this machine, by id. */
  plugins: z.array(plugin),
  /** The views of the factory and its pages, and with `task` those of the task; by id. */
  views: z.array(viewRow),
  /** Without `task`: the summaries of the views of tasks. */
  summaries: z.array(summary),
  /** With `task`: what plugins observed of it, oldest first. */
  observations: z.array(observation),
  /** Records kept of plugins that are no longer installed. */
  kept: z.array(z.strictObject({ plugin: z.string(), records: z.number() })),
  /** Plugins whose part of this answer could not be read; the rest of the answer is whole. */
  failed: z.array(z.string()),
  /** What the limits left out. */
  left: z.strictObject({
    views: z.number(),
    observations: z.number(),
  }),
});

export type ContributionsResponse = z.infer<typeof contributionsAnswer>;
export type ContributedPlugin = z.infer<typeof plugin>;
export type ContributedView = z.infer<typeof viewRow>;
export type ContributedSummary = z.infer<typeof summary>;
export type ContributedObservation = z.infer<typeof observation>;
