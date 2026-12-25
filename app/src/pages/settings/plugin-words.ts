/** What the Settings page says of one plugin of a factory, from how its deliveries stand. */
import type { DeliveryData, PluginData } from "../../contributions/reads.ts";
import { agoText, timeText } from "../../kit/format.ts";
import type { State } from "../../kit/state-mark.tsx";

type Enabled = NonNullable<PluginData["enabled"]>;
type Needs = Pick<PluginData, "missing">;

const many = (count: number, one: string, more: string) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** `In 11m`, from now to a time that is to come; `Now` for one that has come. */
export function inText(at: string, now: string): string {
  const minutes = Math.ceil((Date.parse(at) - Date.parse(now)) / 60_000);
  if (!(minutes > 0)) return "Now";
  if (minutes < 60) return `In ${minutes}m`;
  if (minutes < 48 * 60) return `In ${Math.round(minutes / 60)}h`;
  return `In ${Math.round(minutes / 1440)}d`;
}

/** The state in a word, as the pill of the card has it. */
interface PillState {
  readonly state: State;
  readonly word: string;
  readonly detail?: string;
}

/**
 * What it is not started without, by name: `the credential token and the setting site`. Each is not
 * set, or was set to what cannot be used any more.
 */
export const missingWords = ({ missing }: Needs) =>
  new Intl.ListFormat("en-US").format(
    missing.map(({ kind, name }) => `the ${kind} ${name}`),
  );

export function stateOf(
  { missing }: Needs,
  { delivery, asksMore }: Enabled,
): PillState {
  if (asksMore)
    return {
      state: "warn",
      word: "Not started",
      detail: "It asks for more than was granted",
    };
  if (missing.length > 0)
    return {
      state: "warn",
      word: "Not started",
      detail: "Something it needs has no valid value",
    };
  switch (delivery.state) {
    case "working":
      return { state: "ok", word: "Up to date" };
    case "retrying":
      return { state: "warn", word: "Behind · retrying" };
    case "paused":
      return {
        state: "fail",
        word: "Paused",
        detail: "Its deliveries failed too often",
      };
    case "none":
      return { state: "held", word: "Never synced" };
  }
}

/** `4m ago`, `Just now`, `Yesterday`: an age as a value of its own. */
function agoWords(at: string, now: string): string {
  const short = agoText(at, now);
  if (short === "now") return "Just now";
  return /^[\d,]+[mhd]$/.test(short)
    ? `${short} ago`
    : short.charAt(0).toUpperCase() + short.slice(1);
}

const ago = (at: string | undefined, now: string, none: string) =>
  at === undefined
    ? { value: none, quiet: true }
    : { value: agoWords(at, now), detail: timeText(at) };

function nextOf(delivery: DeliveryData, now: string) {
  if (delivery.state === "paused") return { value: "Paused" };
  if (delivery.retryAt !== undefined)
    return {
      value: inText(delivery.retryAt, now),
      detail: timeText(delivery.retryAt),
    };
  return { value: "With the next event" };
}

/** The four facts of the card, in the board's order. */
export function factsOf(
  { missing }: Needs,
  { delivery, asksMore }: Enabled,
  now: string,
) {
  const failing = delivery.failures > 0;
  // One that is not started is sent nothing, so nobody knows what it would be behind by.
  const held = asksMore || missing.length > 0;
  const attempt = failing
    ? ago(delivery.pausedAt, now, "Not recorded")
    : ago(delivery.lastAt, now, "Never");
  return [
    { label: "Last successful sync", ...ago(delivery.lastAt, now, "Never") },
    { label: "Last attempt", ...attempt },
    {
      label: "Behind by",
      value: failing
        ? many(delivery.failures, "failed delivery", "failed deliveries")
        : held
          ? "Not known"
          : "Up to date",
    },
    {
      label: "Next try",
      ...(held ? { value: "Not started" } : nextOf(delivery, now)),
    },
  ];
}

/** What it adds to the pages and what it was sent, as counts. */
export const countsOf = (plugin: PluginData, enabled: Enabled) => [
  {
    count: enabled.declares.length,
    of: enabled.declares.length === 1 ? "view" : "views",
  },
  {
    count: plugin.subscribes.length,
    of: plugin.subscribes.length === 1 ? "kind of event" : "kinds of event",
  },
  {
    count: enabled.delivery.delivered,
    of:
      enabled.delivery.delivered === 1 ? "event delivered" : "events delivered",
  },
];

/** The events that were left out for it, as a sentence; nothing when none was. */
export function skippedWords(
  { skipped }: DeliveryData,
  now: string,
): string | undefined {
  if (skipped === undefined || skipped.count === 0) return undefined;
  const { type, at, reason } = skipped.last;
  const last = `the last a ${type}, ${agoWords(at, now).replace(/^[JY]/, (first) => first.toLowerCase())}`;
  const why = reason === undefined ? "" : ` (${reason})`;
  return `${many(skipped.count, "event was", "events were")} left out because the runtime could not publish ${skipped.count === 1 ? "it" : "them"}: ${last}${why}. The plugin did not fail.`;
}

/** Where else it runs, for a plugin that is not enabled here. */
export function elsewhereWords({ source, elsewhere }: PluginData): string {
  const how = source === "linked" ? "Linked" : "Installed";
  if (elsewhere === 0) return `${how}, not enabled`;
  return `${how}, enabled for ${many(elsewhere, "other factory", "other factories")}`;
}

export const recordsWords = (records: number) =>
  many(records, "record kept", "records kept");
