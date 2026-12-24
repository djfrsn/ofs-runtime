/** A plugin's package: a folder with `ofs-plugin.json` and the entry point it names. */
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import semver from "semver";
import { z } from "zod";
import { isObject } from "../load/json.js";
import { messageOf, plain, PluginError } from "./errors.js";
import { API_VERSION, PERMISSIONS } from "./protocol.js";
import {
  credentialsSchema,
  declaredProblems,
  settingsSchema,
} from "./settings.js";
import { subscribedSchema, subscriptionProblems } from "./subscription.js";

const MANIFEST_FILE = "ofs-plugin.json";
const DELIVERY = "tasks:delivery";

/** Reverse-domain style: two or more parts of lower-case letters, digits and inner hyphens. */
const PLUGIN_ID =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** The id is also a folder name in the store, so nothing else may be joined to a path. */
export const isPluginId = (id: string): boolean =>
  id.length <= 100 && PLUGIN_ID.test(id);

export const manifestSchema = z.strictObject({
  id: z
    .string()
    .refine(
      isPluginId,
      "is not a reverse-domain id in lower case, such as com.example.hello (at most 100 characters)",
    ),
  name: z
    .string()
    .max(80)
    .refine(
      (name) => name.trim() !== "" && plain(name) === name,
      "must have words and no control characters",
    ),
  version: z
    .string()
    .refine(
      (version) => /^\d\S*$/.test(version) && semver.valid(version) !== null,
      "is not a version such as 1.2.0",
    ),
  apiVersion: z.literal(API_VERSION),
  entrypoint: z.string().min(1),
  permissions: z
    .array(
      z.enum(PERMISSIONS, {
        error: (issue) =>
          `${JSON.stringify(issue.input)} is not a permission; there are: ${PERMISSIONS.join(", ")}`,
      }),
    )
    .refine(
      (all) => new Set(all).size === all.length,
      "names a permission twice",
    ),
  /** The published events it wants (docs/plugins.md, "Subscribing to events"). */
  events: z.array(subscribedSchema).default([]),
  /**
   * What a person sets for it, and the credentials it is handed. Absent and not empty when it
   * declares none, so that an older runtime can still read what is kept of such a plugin.
   */
  settings: settingsSchema.exactOptional(),
  credentials: credentialsSchema.exactOptional(),
});

export type PluginManifest = z.infer<typeof manifestSchema>;

export interface PluginPackage {
  readonly root: string;
  /** Absolute path of the entry point. */
  readonly entry: string;
  readonly manifest: PluginManifest;
}

/** The problems of a schema, each with the field it is about. */
export function problemsText(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join("; ");
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

function entryOf(root: string, entrypoint: string): string {
  const shown = JSON.stringify(entrypoint);
  const outside = `entrypoint: ${shown} is outside the package; name a file inside it, relative to ${MANIFEST_FILE}`;
  const entry = resolve(root, entrypoint);
  if (isAbsolute(entrypoint) || !inside(root, entry))
    throw new PluginError(outside);
  if (statSync(entry, { throwIfNoEntry: false })?.isFile() !== true)
    throw new PluginError(
      `entrypoint: ${shown} is not a file of the package; build the plugin first`,
    );
  // A link inside the package may lead out of it.
  if (!inside(realpathSync(root), realpathSync(entry)))
    throw new PluginError(outside);
  return entry;
}

function readManifest(root: string): PluginManifest {
  const file = join(root, MANIFEST_FILE);
  let given: unknown;
  try {
    given = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new PluginError(
      `cannot read the manifest ${file}: ${messageOf(error)}`,
    );
  }
  // Before the other fields: a manifest for another version may have other fields.
  const asked = isObject(given) ? given["apiVersion"] : undefined;
  if (Number.isInteger(asked) && asked !== API_VERSION)
    throw new PluginError(
      `apiVersion: the plugin is written for version ${String(asked)} of the plugin interface and this runtime speaks version ${API_VERSION}; use a build of the plugin for version ${API_VERSION}, or another version of ofs`,
    );
  const read = manifestSchema.safeParse(given);
  if (!read.success)
    throw new PluginError(
      `the manifest ${file} is not valid: ${problemsText(read.error)}`,
    );
  const problems = subscriptionProblems(read.data.events);
  if (read.data.events.length > 0 && !read.data.permissions.includes(DELIVERY))
    problems.push(`events: need the permission ${DELIVERY}`);
  const { settings = [], credentials = [] } = read.data;
  problems.push(...declaredProblems(settings, credentials));
  if (problems.length > 0)
    throw new PluginError(
      `the manifest ${file} is not valid: ${problems.join("; ")}`,
    );
  return read.data;
}

/** Reads and checks the package at `root`. Runs nothing of it. */
export function readPackage(root: string): PluginPackage {
  const manifest = readManifest(root);
  return { root, entry: entryOf(root, manifest.entrypoint), manifest };
}
