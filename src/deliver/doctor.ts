/**
 * `ofs doctor`'s check of a factory that declares a delivery: `gh` is on the PATH of the
 * commands the runtime runs, and it is signed in for the host of the remote the task's branch
 * would be pushed to. No credential is read or printed: the check reports only whether `gh`
 * answered, never its output, and never asks it for a token.
 */
import { git } from "../registry/git.js";
import { parseRemoteUrl } from "../registry/remote.js";
import type { EffectiveFactory, Scope, Stage } from "../model/types.js";
import { PROGRAM_TIMEOUT_MS, programPath, runProgram } from "./programs.js";
import { rawDeliver, deliverSettings } from "./settings.js";
import { chooseRemoteName, remoteNames } from "./target.js";

/** One line of `ofs doctor`. */
export interface DeliveryCheck {
  status: "ok" | "fail";
  detail: string;
}

/** Whether the stage declares a delivery (a malformed value is `ofs validate`'s to report). */
function delivers(stage: Stage): boolean {
  try {
    return deliverSettings(rawDeliver(stage.ext), stage.name) !== undefined;
  } catch {
    return false;
  }
}

/** Whether any leaf stage of a scope or of one inside it declares a delivery. */
function scopeDelivers(scope: Scope): boolean {
  return Object.values(scope.stages).some((stage: Stage) =>
    stage.kind === "scope" ? scopeDelivers(stage.scope) : delivers(stage),
  );
}

/** Whether any leaf stage of the factory declares a delivery. */
export function declaresDelivery(factory: EffectiveFactory): boolean {
  return factory.blueprint ? scopeDelivers(factory.blueprint.root) : false;
}

/**
 * The host a delivery from this checkout would push to: the host of the remote the delivery
 * would choose (`chooseRemoteName`: `origin`, else the only remote), when its URL is a forge
 * URL. Undefined for a checkout whose remote is a local path, one with several remotes and no
 * `origin`, and one with none. The URL itself is never returned or printed.
 */
export async function deliveryHost(
  checkout: string,
): Promise<string | undefined> {
  const list = await git(checkout, ["remote"]);
  if (list.code !== 0) return undefined;
  const chosen = chooseRemoteName(remoteNames(list.stdout));
  if (chosen === undefined) return undefined;
  const url = await git(checkout, ["remote", "get-url", chosen]);
  if (url.code !== 0) return undefined;
  return parseRemoteUrl(url.stdout.trim())?.host;
}

/**
 * Whether `gh` is there and signed in for `host` (the host of the remote, when it is known).
 * `gh auth status` is the only command run, without `--show-token`.
 */
export async function checkGhSignIn(
  env: NodeJS.ProcessEnv,
  host: string | undefined,
  cwd: string,
): Promise<DeliveryCheck> {
  const gh = programPath("gh", env);
  if (gh === undefined) {
    return {
      status: "fail",
      detail:
        "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs; install it from cli.github.com",
    };
  }
  const args = [
    "auth",
    "status",
    ...(host === undefined ? [] : ["--hostname", host]),
  ];
  const result = await runProgram(gh, args, {
    cwd,
    env,
    timeoutMs: PROGRAM_TIMEOUT_MS,
  });
  const where = host === undefined ? "" : ` for ${host}`;
  if (result.code === 0)
    return { status: "ok", detail: `${gh}, signed in${where}` };
  return {
    status: "fail",
    detail: `${gh} is not signed in${where}; run: gh auth login${host === undefined ? "" : ` --hostname ${host}`}`,
  };
}
