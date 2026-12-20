/**
 * The identities a factory uses: the names its delivering stages carry (`x-ofs.deliver.as`) and
 * the ones its posting review stages carry (`x-ofs.postReview.as`), and the error for a name this
 * machine does not declare.
 *
 * A factory holds the name only, so `ofs validate` accepts any well-formed one wherever the
 * factory is validated; whether the machine knows it is a question about the machine, like an
 * unmapped role (docs/review.md), and `ofs validate` on the machine, `ofs doctor` and the step
 * itself each report it (decision 326).
 */
import { deliverSettings, rawDeliver } from "../deliver/settings.js";
import { postReviewSettings, rawPostReview } from "../review/post-settings.js";
import type {
  Diagnostic,
  EffectiveFactory,
  JsonObject,
  Scope,
} from "../model/types.js";
import { DEFAULT_IDENTITY, type IdentityMap } from "./config.js";

/** One stage that names an identity, and where it says so. */
interface IdentityUse {
  /** The name the stage names. */
  identity: string;
  stage: string;
  /** JSON pointer of the setting in `factory.yaml`. */
  pointer: string;
  /** What the stage does as that identity, for the diagnostic's own words. */
  what: "delivers" | "posts its review";
}

/** The identity a stage's `x-ofs.deliver` names, or undefined (a malformed value is `ofs validate`'s). */
function stageIdentity(ext: JsonObject): string | undefined {
  try {
    return deliverSettings(rawDeliver(ext), "stage")?.as;
  } catch {
    return undefined;
  }
}

/** The identity a stage's `x-ofs.postReview` names, or undefined. */
function postIdentityOf(ext: JsonObject): string | undefined {
  try {
    return postReviewSettings(rawPostReview(ext), "stage")?.as;
  } catch {
    return undefined;
  }
}

/** Every stage of a scope, and of one inside it, that names an identity. */
function usesIn(scope: Scope, at: string): IdentityUse[] {
  const out: IdentityUse[] = [];
  for (const stage of Object.values(scope.stages)) {
    const stageAt = `${at}/stages/${stage.name}`;
    if (stage.kind === "scope") {
      out.push(...usesIn(stage.scope, stageAt));
      continue;
    }
    const identity = stageIdentity(stage.ext);
    if (identity !== undefined)
      out.push({
        identity,
        stage: stage.name,
        pointer: `${stageAt}/x-ofs/deliver/as`,
        what: "delivers",
      });
    const posting = postIdentityOf(stage.ext);
    if (posting !== undefined)
      out.push({
        identity: posting,
        stage: stage.name,
        pointer: `${stageAt}/x-ofs/postReview/as`,
        what: "posts its review",
      });
  }
  return out;
}

/** Every stage of the factory that names an identity, in the order the blueprint holds them. */
function identityUses(factory: EffectiveFactory): IdentityUse[] {
  return factory.blueprint ? usesIn(factory.blueprint.root, "/blueprint") : [];
}

/** The identities a factory uses, each once and sorted; the reserved `default` is not one. */
export function identitiesUsed(factory: EffectiveFactory): string[] {
  const names = new Set(
    identityUses(factory)
      .map((use) => use.identity)
      .filter((name) => name !== DEFAULT_IDENTITY),
  );
  return [...names].toSorted((a, b) => a.localeCompare(b));
}

/**
 * `identity/unmapped` for every identity the factory names that this machine does not declare.
 * An error: a delivery that meets it cannot be made, and the message says where to declare it.
 */
export function identityDiagnostics(
  factory: EffectiveFactory,
  declared: IdentityMap | undefined,
  configFile: string,
): Diagnostic[] {
  const known = declared ?? {};
  const out: Diagnostic[] = [];
  const said = new Set<string>();
  for (const use of identityUses(factory)) {
    if (use.identity === DEFAULT_IDENTITY) continue;
    if (known[use.identity] !== undefined) continue;
    if (said.has(use.identity)) continue;
    said.add(use.identity);
    out.push({
      code: "identity/unmapped",
      severity: "error",
      message: `Stage \`${use.stage}\` ${use.what} as the identity \`${use.identity}\`, which this machine does not declare. Add \`identities.${use.identity}\` to the machine config (${configFile}); see docs/config.md.`,
      file: "factory.yaml",
      pointer: use.pointer,
    });
  }
  return out;
}
