/**
 * `ofs doctor`'s check of a factory that declares a delivery: `gh` is on the PATH of the
 * commands the runtime runs, and it is signed in for the host of the remote the task's branch
 * would be pushed to. A factory that uses stacks needs the `gh stack` extension as well. No
 * credential is read or printed: the check reports only whether `gh` answered, never its output,
 * and never asks it for a token.
 */
import { git } from "../registry/git.js";
import { parseRemoteUrl, type RemoteRepo } from "../registry/remote.js";
import type { EffectiveFactory, Scope, Stage } from "../model/types.js";
import { PROGRAM_TIMEOUT_MS, programPath, runProgram } from "./programs.js";
import { rawDeliver, deliverSettings } from "./settings.js";
import { ghStackInList, INSTALL_GH_STACK } from "./stack.js";
import { chooseRemoteName, remoteAddresses } from "./target.js";

/** The extension a stack is made with, as a check names it. */
const GH_STACK_EXTENSION = "the gh stack extension (github/gh-stack)";

/** One line of `ofs doctor`. */
export interface DeliveryCheck {
  status: "ok" | "fail";
  detail: string;
  /** `detail` without the folder a program is in, for a reader who may see none. */
  withoutFolder?: string;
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
 * The repository a delivery from this checkout would push to: that of the remote the delivery
 * would choose (`chooseRemoteName`: `origin`, else the only remote), when its URL is a forge
 * URL. Undefined for a checkout whose remote is a local path, one with several remotes and no
 * `origin`, and one with none. The URL itself is never returned or printed.
 */
export async function deliveryRemote(
  checkout: string,
): Promise<RemoteRepo | undefined> {
  const list = await git(checkout, ["remote", "-v"]);
  if (list.code !== 0) return undefined;
  const known = remoteAddresses(list.stdout);
  const chosen = chooseRemoteName([...known.keys()]);
  const address = chosen === undefined ? undefined : known.get(chosen)?.fetch;
  return address === undefined ? undefined : parseRemoteUrl(address);
}

/** The host of that repository; undefined where `deliveryRemote` is. */
export async function deliveryHost(
  checkout: string,
): Promise<string | undefined> {
  return (await deliveryRemote(checkout))?.host;
}

/**
 * Whether the factory uses stacks: its log holds a task that was started on top of another one
 * (`task.created` with `onto`). That is the one rule `ofs doctor` uses, and one row of the log
 * answers it, so the check costs the same on a log of any size (decision 313).
 */
export function usesStacks(store: FactoryLog): boolean {
  return store.anyEventWith("task.created", '"onto"');
}

/** What `usesStacks` needs of a factory's state store. */
interface FactoryLog {
  anyEventWith: (type: "task.created", text: string) => boolean;
}

/**
 * Whether the `gh stack` extension a delivery of a stack needs is installed: `gh extension list`
 * is the only command run, and its output is not printed.
 */
export async function checkGhStack(
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<DeliveryCheck> {
  const gh = programPath("gh", env);
  if (gh === undefined) {
    return {
      status: "fail",
      detail:
        "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs, so the gh stack extension cannot be there either; install it from cli.github.com",
    };
  }
  const result = await runProgram(gh, ["extension", "list"], {
    cwd,
    env,
    timeoutMs: PROGRAM_TIMEOUT_MS,
  });
  if (result.code === 0 && ghStackInList(result.stdout))
    return { status: "ok", detail: `${GH_STACK_EXTENSION} is installed` };
  return {
    status: "fail",
    detail: `${GH_STACK_EXTENSION} is not installed, and a task of this factory was started on top of another one, so its delivery needs it; install it with: ${INSTALL_GH_STACK}`,
  };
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
  const isIn = result.code === 0;
  const said = isIn
    ? `, signed in${where}`
    : ` is not signed in${where}; run: gh auth login${host === undefined ? "" : ` --hostname ${host}`}`;
  return {
    status: isIn ? "ok" : "fail",
    detail: `${gh}${said}`,
    withoutFolder: `gh${said}`,
  };
}
