/**
 * What a manifest subscribes to, held against the published set (docs/published-events.md): a
 * type has to be published, in the version named, and an experimental one has to be asked for as
 * such.
 */
import { z } from "zod";
import { PUBLISHED, PUBLISHED_TYPES } from "../published/events.js";

/** One line of a manifest's `events`. */
export const subscribedSchema = z.strictObject({
  type: z.string(),
  version: z.int().min(0),
  /** The plugin's author knows that this type may change or go in any release. */
  experimental: z.literal(true).exactOptional(),
});

export type Subscribed = z.infer<typeof subscribedSchema>;

/** `task.ended@1`: a subscription as a binding keeps it and a person reads it. */
export const subscribedKey = ({ type, version }: Subscribed): string =>
  `${type}@${version}`;

/** As `subscribedKey`, with what a person must know before granting it. */
export const subscribedText = (event: Subscribed): string =>
  `${subscribedKey(event)}${event.experimental === true ? " (experimental: may change or go in any release)" : ""}`;

function problemOf(event: Subscribed): string | undefined {
  const { type, version, experimental } = event;
  const known = PUBLISHED_TYPES.find((name) => name === type);
  if (known === undefined)
    return `.type: ${JSON.stringify(type)} is not a published event type; there are: ${PUBLISHED_TYPES.join(", ")}`;
  const published = PUBLISHED[known];
  if (version !== published.version)
    return `.version: ${type} is published in version ${published.version}, not ${version}`;
  if (published.stability === "experimental" && experimental !== true)
    return `: ${type} is experimental: it may change or go in any release of ofs, with no new version; to subscribe to it all the same, add "experimental": true`;
  if (published.stability === "stable" && experimental === true)
    return `.experimental: ${type} is stable; take "experimental" out`;
  return undefined;
}

/** What is wrong with a manifest's `events`, each problem with its place. */
export function subscriptionProblems(events: readonly Subscribed[]): string[] {
  const types = events.map((event) => event.type);
  return events.flatMap((event, at) => {
    const problem =
      types.indexOf(event.type) === at
        ? problemOf(event)
        : `.type: names ${event.type} twice`;
    return problem === undefined ? [] : [`events.${at}${problem}`];
  });
}
