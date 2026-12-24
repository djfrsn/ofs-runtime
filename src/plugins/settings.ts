/**
 * What a manifest declares that a person has to supply (docs/plugins.md, "Settings" and
 * "Credentials"): the shape of both lists, and whether a value fits the setting it is for.
 */
import { z } from "zod";
import { plain } from "./errors.js";
import type { SettingValue } from "./protocol.js";

const LIMITS = {
  settings: 50,
  credentials: 20,
  options: 50,
  labelChars: 80,
  aboutChars: 200,
  textChars: 4000,
} as const;

export const words = (max: number) =>
  z
    .string()
    .max(max)
    .refine(
      (text) => text.trim() !== "" && plain(text) === text,
      "must have words and no control characters",
    );

/** Lower case only: it is also in a file's name, and some systems do not tell the cases apart. */
export const nameSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]{0,63}$/,
    "is not a name of lower-case letters, digits and hyphens that starts with a letter",
  );

const common = {
  name: nameSchema,
  label: words(LIMITS.labelChars),
  required: z.boolean().exactOptional(),
};

const settingSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...common,
    type: z.literal("text"),
    default: z.string().exactOptional(),
  }),
  z.strictObject({
    ...common,
    type: z.literal("integer"),
    default: z.int().exactOptional(),
  }),
  z.strictObject({
    ...common,
    type: z.literal("boolean"),
    default: z.boolean().exactOptional(),
  }),
  z.strictObject({
    ...common,
    type: z.literal("choice"),
    options: z
      .array(words(LIMITS.labelChars))
      .min(1)
      .max(LIMITS.options)
      .refine(
        (all) => new Set(all).size === all.length,
        "names an option twice",
      ),
    default: z.string().exactOptional(),
  }),
]);

/** One entry of a manifest's `settings`. */
export type Setting = z.infer<typeof settingSchema>;

export const settingsSchema = z.array(settingSchema).max(LIMITS.settings);

const credentialSchema = z.strictObject({
  name: nameSchema,
  label: words(LIMITS.labelChars),
  /** What the plugin does with it, for the person who grants it. */
  for: words(LIMITS.aboutChars),
});

/** One entry of a manifest's `credentials`. */
export type Credential = z.infer<typeof credentialSchema>;

export const credentialsSchema = z
  .array(credentialSchema)
  .max(LIMITS.credentials);

/** Where a credential comes from: a variable of the runner's environment, or a command's output. */
const sourceSchema = z.union([
  z.strictObject({ env: z.string() }),
  z.strictObject({ command: z.string() }),
]);

export type Source = z.infer<typeof sourceSchema>;

/** What a person supplied under one name, as it is kept: a setting's value or a credential's source. */
export const suppliedSchema = z.union([
  z.strictObject({
    value: z.union([z.string(), z.number(), z.boolean()]),
    at: z.string(),
  }),
  z.strictObject({ source: sourceSchema, at: z.string() }),
]);

export type Supplied = z.infer<typeof suppliedSchema>;

/** Why a value does not fit the setting; undefined when it does. */
export function misfit(
  setting: Setting,
  value: SettingValue,
): string | undefined {
  switch (setting.type) {
    case "text": {
      const text = z.string().safeParse(value);
      if (!text.success) return "is not a text";
      if (text.data.trim() === "") return "has no words";
      return text.data.length > LIMITS.textChars
        ? `is longer than ${LIMITS.textChars} characters`
        : undefined;
    }
    case "integer":
      return Number.isSafeInteger(value) ? undefined : "is not a whole number";
    case "boolean":
      return value === true || value === false ? undefined : "is not yes or no";
    case "choice":
      return setting.options.some((option) => option === value)
        ? undefined
        : `is not one of: ${setting.options.join(", ")}`;
  }
}

/** What a person typed as a value of the setting's type, or as it is when it is none. */
export function typedValue(setting: Setting, text: string): SettingValue {
  if (setting.type === "integer" && /^[+-]?\d+$/.test(text))
    return Number(text);
  if (setting.type === "boolean") {
    if (text === "yes" || text === "true") return true;
    if (text === "no" || text === "false") return false;
  }
  return text;
}

/** What the shapes do not say: each name once over both lists, and a default that fits. */
export function declaredProblems(
  settings: readonly Setting[],
  credentials: readonly Credential[],
): string[] {
  const names = [...settings, ...credentials].map(({ name }) => name);
  const twice = new Set(names.filter((name, at) => names.indexOf(name) !== at));
  const defaults = settings.flatMap((setting, at) => {
    if (setting.default === undefined) return [];
    const why = misfit(setting, setting.default);
    return why === undefined ? [] : [`settings.${at}.default: ${why}`];
  });
  return [
    ...[...twice].map(
      (name) =>
        `settings, credentials: the name ${JSON.stringify(name)} is used twice`,
    ),
    ...defaults,
  ];
}
