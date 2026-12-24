/** The check of what a plugin declares with `register`, before the host stores it. */
import { z } from "zod";
import { checkView } from "../app/view.js";
import { PUBLISHED_TYPES } from "../published/events.js";
import { PluginError } from "./errors.js";
import { problemsText, type PluginManifest } from "./manifest.js";
import { measureProblems, measuresSchema } from "./measures.js";
import type { Declarations, Permission } from "./protocol.js";

export const declarationsSchema = z.strictObject({
  events: z.array(
    z.enum(PUBLISHED_TYPES, {
      error: (issue) =>
        `${JSON.stringify(issue.input)} is not a published event type; there are: ${PUBLISHED_TYPES.join(", ")}`,
    }),
  ),
  jobs: z.array(
    z.strictObject({
      id: z
        .string()
        .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "is not a name in lower case"),
      interval: z
        .string()
        .regex(/^[1-9]\d{0,3}[mhd]$/, "is not an interval such as 15m, 6h, 1d"),
    }),
  ),
  views: z.array(
    z.strictObject({
      id: z.string(),
      attach: z.enum(["task", "factory", "page"]),
      title: z.string(),
      components: z.number(),
    }),
  ),
  measures: measuresSchema.exactOptional(),
});

function repeated(what: string, names: readonly string[]): string[] {
  const twice = new Set(names.filter((name, at) => names.indexOf(name) !== at));
  return [...twice].map(
    (name) => `${what}: declares ${JSON.stringify(name)} twice`,
  );
}

/** A view's own rules are those of `src/app/view.ts`; here its id must also name the plugin. */
function viewProblems(
  views: Declarations["views"],
  pluginId: string,
): string[] {
  return views.flatMap((view, at) => {
    const checked = checkView({ ...view, body: [] });
    const problems = checked.ok
      ? []
      : checked.problems.map(
          ({ path, message }) => `views.${at}.${path}: ${message}`,
        );
    if (!view.id.startsWith(`${pluginId}/`))
      problems.push(`views.${at}.id: must start with ${pluginId}/`);
    return problems;
  });
}

/**
 * The declarations, checked; throws a `PluginError` that says what is wrong. `permissions` are
 * the ones granted to the plugin.
 */
export function checkDeclarations(
  given: unknown,
  plugin: Pick<PluginManifest, "id" | "permissions" | "events">,
): Declarations {
  const read = declarationsSchema.safeParse(given);
  if (!read.success)
    throw new PluginError(
      `declared what is not valid: ${problemsText(read.error)}`,
    );
  const declared = read.data;
  const { measures = [] } = declared;
  const needs: [string, number, Permission][] = [
    ["events", declared.events.length, "tasks:delivery"],
    ["jobs", declared.jobs.length, "jobs:sync"],
    ["views", declared.views.length, "ui:contribute"],
    ["measures", measures.length, "metrics:contribute"],
  ];
  const beyond = needs.filter(
    ([, count, permission]) =>
      count > 0 && !plugin.permissions.includes(permission),
  );
  if (beyond.length > 0)
    throw new PluginError(
      `declared more than its permissions cover: ${beyond.map(([what, , permission]) => `${what} need ${permission}`).join("; ")}`,
    );
  const jobIds = declared.jobs.map((job) => job.id);
  const viewIds = declared.views.map((view) => view.id);
  const named = plugin.events.map((event) => event.type);
  const unnamed = declared.events.filter((type) => !named.includes(type));
  const problems = [
    ...unnamed.map(
      (type) =>
        `events: declares ${type}, which the manifest's "events" do not name`,
    ),
    ...repeated("events", declared.events),
    ...repeated("jobs", jobIds),
    ...repeated("views", viewIds),
    ...viewProblems(declared.views, plugin.id),
    ...repeated(
      "measures",
      measures.map(({ id }) => id),
    ),
    ...measureProblems(measures, plugin.id),
  ];
  if (problems.length > 0)
    throw new PluginError(`declared what is not valid: ${problems.join("; ")}`);
  return declared;
}
