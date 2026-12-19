/**
 * The named GitHub identities of this machine: `identities` in `$OFS_HOME/config.yaml`, a name
 * and where the token of that name comes from (docs/config.md).
 *
 * A factory holds the name only (`x-ofs.deliver.as`), so factory files carry no credential, no
 * App id and no machine path. The runtime never writes a token, a key or a key's path anywhere
 * but into the one `gh` process of the step that named the identity (docs/delivery.md).
 */
import { isAbsolute } from "node:path";
import { z } from "zod";

/** Identity names: the keys of `identities`, and what a stage names with `x-ofs.deliver.as`. */
export const IDENTITY_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** The reserved name that always means this machine's own `gh` sign-in, declared or not. */
export const DEFAULT_IDENTITY = "default";

/** The host whose API is the public one and whose name `gh` needs no `GH_HOST` for. */
export const GITHUB_HOST = "github.com";

/** How long the program of a `command` source may take before it is killed. */
export const IDENTITY_COMMAND_TIMEOUT_MS = 30_000;

/** This machine's own `gh` sign-in: what the runtime has always used. */
const ghSource = z.object({ source: z.literal("gh") }).strict();

/** The token is a variable of the runtime's own environment. */
const envSource = z
  .object({
    source: z.literal("env"),
    name: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be a variable name"),
  })
  .strict();

/** The token is the trimmed standard output of a program, run without a shell. */
const commandSource = z
  .object({
    source: z.literal("command"),
    run: z.array(z.string().min(1)).min(1),
  })
  .strict();

/** A GitHub App: the runtime signs a JSON Web Token with the key and asks for an installation token. */
const appSource = z
  .object({
    source: z.literal("app"),
    appId: z.number().int().min(1),
    installationId: z.number().int().min(1),
    keyFile: z
      .string()
      .min(1)
      .refine((p) => isAbsolute(p), { message: "must be an absolute path" }),
  })
  .strict();

const identitySchema = z.discriminatedUnion("source", [
  ghSource,
  envSource,
  commandSource,
  appSource,
]);

/**
 * `identities` of the machine config. The reserved name `default` means this machine's own `gh`
 * sign-in whether it is declared or not, so declaring it as anything else is refused rather than
 * silently ignored.
 */
export const identitiesSchema = z
  .record(
    z
      .string()
      .regex(
        IDENTITY_NAME,
        "must be an identity name (letters, digits, - and _)",
      ),
    identitySchema,
  )
  .superRefine((map, ctx) => {
    const reserved = map[DEFAULT_IDENTITY];
    if (reserved !== undefined && reserved.source !== "gh") {
      ctx.addIssue({
        code: "custom",
        path: [DEFAULT_IDENTITY, "source"],
        message: `the reserved name ${DEFAULT_IDENTITY} always means this machine's own gh sign-in, so it can only be declared as { source: gh }`,
      });
    }
  });

/** One identity as the machine declares it. */
export type IdentitySource = z.output<typeof identitySchema>;

/** Every identity this machine declares, by name. */
export type IdentityMap = z.output<typeof identitiesSchema>;

/** The permissions a step asks an App identity for, by the forge's own names. */
export type TokenPermissions = Readonly<Record<string, "read" | "write">>;
