/**
 * What the control room's first-run pages send and are answered: registering a factory from a
 * folder of this machine, and mapping a repository to its checkout (docs/first-run.md). The
 * acts are a person's alone. A folder is what the person typed: the server answers with no folder
 * of this machine, and a refusal names none but the one that was typed.
 */
import { z } from "zod";
import { Refused } from "./act.js";

export const REGISTER_PATH = "/api/act/register";
export const CHECKOUT_PATH = "/api/act/checkout";

/** A folder as a person types it: whole, from `/`, `~` or a drive. The server says when it is not. */
const folder = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((path) => !path.includes("\0"), "a folder's path has no NUL");

export const RegisterBody = z.strictObject({ path: folder });
export type RegisterBody = z.infer<typeof RegisterBody>;

export const Registered = z
  .object({
    factory: z.object({ id: z.string(), name: z.string() }).strict(),
    /** False when the folder was registered already: its entry was read again. */
    created: z.boolean(),
    /** Each repository the factory declares up front, and whether this machine has its checkout. */
    repositories: z.array(
      z.object({ repository: z.string(), mapped: z.boolean() }).strict(),
    ),
    /** The runtime's warnings, without a folder of this machine. */
    notes: z.array(z.string()),
  })
  .strict();
export type Registered = z.infer<typeof Registered>;

export const CheckoutBody = z.strictObject({
  /** `owner/name`, or `forge:owner/name`. */
  repository: z.string().trim().min(1).max(400),
  path: folder,
});
export type CheckoutBody = z.infer<typeof CheckoutBody>;

export const CheckedOut = z
  .object({
    /** The repository as the machine config now names it. */
    repository: z.string(),
    notes: z.array(z.string()),
  })
  .strict();
export type CheckedOut = z.infer<typeof CheckedOut>;

/** A refusal of these acts: with what is wrong in the factory's files, where that is why. */
export const SetupRefused = Refused.extend({
  problems: z.array(z.string()).optional(),
});
export type SetupRefused = z.infer<typeof SetupRefused>;
