/**
 * The names in the machine's config that work for one version (docs/removed.md). `ofs validate` and
 * `ofs doctor` say of each what to write.
 */
import { IMPLEMENTER, OLD_IMPLEMENTER } from "../review/roles.js";

export interface OldName {
  name: string;
  /** What to write in its place. */
  instead: string;
}

interface RolesAsRead<Mapping> {
  roles?: Record<string, Mapping>;
  oldNames?: OldName[];
}

/** The roles with the implementer's under both of its names (915), and the older one if it is written. */
export function rolesAsRead<Mapping>(
  roles: Record<string, Mapping> | undefined,
): RolesAsRead<Mapping> {
  const now = roles?.[IMPLEMENTER];
  const old = roles?.[OLD_IMPLEMENTER];
  const role = now ?? old;
  if (role === undefined) return {};
  const both = { ...roles, [IMPLEMENTER]: role, [OLD_IMPLEMENTER]: role };
  if (old === undefined) return { roles: both };
  const instead =
    now === undefined
      ? `write roles.${IMPLEMENTER} in its place`
      : `remove it: roles.${IMPLEMENTER} says the same`;
  return {
    roles: both,
    oldNames: [{ name: `roles.${OLD_IMPLEMENTER}`, instead }],
  };
}
