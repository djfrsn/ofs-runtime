/** What the Settings page says of the server's answer, as words. Nothing here draws. */
import { agoText } from "../../kit/format.ts";
import type {
  AgentData,
  DelegateData,
  DoctorData,
  RegisteredData,
  SourceData,
  TargetData,
  TurnData,
} from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

/** The runtime's home is never named by its folder: no answer of the server has it. */
export const HOME = "The runtime's home";

interface AgentStanding {
  readonly text: string;
  readonly state?: "ok" | "fail";
  readonly icon?: "check" | "close";
}

interface FolderSaid {
  readonly text: string;
  readonly mono: boolean;
  readonly under?: string;
}

/** How an agent stands here. Whether it is signed in only `ofs doctor` can say: it opens a session. */
export function agentState(agent: AgentData): AgentStanding {
  if (!agent.program)
    return { text: "Program not found", state: "fail", icon: "close" };
  if (agent.setUp) return { text: "Set up", state: "ok", icon: "check" };
  return { text: "Not set up" };
}

/** The credential an agent would be given, by the names of variables. */
function credentialWords(agent: AgentData): string | undefined {
  const { credential } = agent;
  if (credential === undefined) return undefined;
  const { used, metered, notPassed } = credential;
  const how =
    used === undefined
      ? "its own sign-in, no variable is passed"
      : metered
        ? `${used}, an API key billed by use`
        : used;
  const not =
    notPassed.length > 0 ? `; ${notPassed.join(", ")} set and not passed` : "";
  return `Credential: ${how}${not}.`;
}

/** The line under an agent's name. */
export function agentWords(agent: AgentData): string {
  const first = agent.chosen ? "Runs the workers that name no agent. " : "";
  return (
    first + (credentialWords(agent) ?? "An agent the machine config adds.")
  );
}

/** An agent and its model, as a role has them. */
export function targetWords(target: TargetData): string {
  const model =
    target.model ??
    (target.modelBy === undefined
      ? "the agent's own default model"
      : `the model ${target.modelBy} names`);
  const level =
    target.reasoningLevel === undefined
      ? ""
      : ` · reasoning ${target.reasoningLevel}`;
  return `${target.adapter} · ${model}${level}`;
}

/** Where new tasks read a factory's files from. */
export const sourceOf = (factory: RegisteredData) =>
  factory.branch === undefined ? "worktree" : "branch";

export const sourceWords = (factory: RegisteredData) =>
  factory.branch === undefined ? "Working tree" : `Branch ${factory.branch}`;

/** As much of a commit as names it to a person. */
const SHORT_COMMIT = 12;

interface CommitSaid {
  readonly text: string;
  readonly mono: boolean;
  readonly under?: string;
}

/** The commit a factory is read at, and what is so of it. */
export function commitWords(read: SourceData | null | undefined): CommitSaid {
  if (read === undefined) return { text: "Asking", mono: false };
  if (read === null) return { text: "The server does not say", mono: false };
  const { source, branch, commit, uncommitted } = read;
  if (source === "branch")
    return commit === undefined
      ? {
          text: "Not known",
          mono: false,
          under: "The branch cannot be read as it was last fetched.",
        }
      : {
          text: commit.slice(0, SHORT_COMMIT),
          mono: true,
          under: "The branch as last fetched.",
        };
  if (commit === undefined)
    return { text: "None: the folder is at no commit of git", mono: false };
  const on =
    branch === undefined
      ? "Checked out, on no branch"
      : `Checked out on ${branch}`;
  return {
    text: commit.slice(0, SHORT_COMMIT),
    mono: true,
    under:
      uncommitted === true
        ? `${on}, with changes that are not committed. A task reads those too.`
        : `${on}, with nothing uncommitted.`,
  };
}

/** `30 min`, `1 h 30 min`, `90 s` as `1 min 30 s`. */
export function secondsWords(seconds: number): string {
  const parts: readonly (readonly [number, string])[] = [
    [Math.floor(seconds / 3600), "h"],
    [Math.floor((seconds % 3600) / 60), "min"],
    [seconds % 60, "s"],
  ];
  return parts
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `${count} ${unit}`)
    .join(" ");
}

/** The two limits of a stage in a line. */
export const turnWords = ({ stallSeconds, maxSeconds }: TurnData) =>
  `Silent for ${secondsWords(stallSeconds)}, ${maxSeconds === undefined ? "no cap" : `at most ${secondsWords(maxSeconds)}`}`;

/** Where a factory's folder is, without a folder of this machine. */
export function folderWords(factory: RegisteredData): FolderSaid {
  const { folder } = factory;
  switch (folder.in) {
    case "home":
      return {
        text: folder.path === "" ? "." : folder.path,
        mono: true,
        under: "In the runtime's home",
      };
    case "repository":
      return {
        text: folder.repository,
        mono: true,
        under:
          folder.path === ""
            ? "The root of the repository's checkout"
            : `${folder.path}, in the repository's checkout`,
      };
    case "elsewhere":
      return { text: "Outside the runtime's home", mono: false };
  }
}

/**
 * What a delegate may do, one line for each rule. `name` is how a stage is said: by its name, or by
 * its identifier for the title.
 */
export function delegateWords(
  delegate: DelegateData,
  name: (stage: string) => string = stageName,
): string {
  const gates = delegate.gates.map(({ factory, gate, stage, answers }) => {
    const where = stage === undefined ? gate : `${gate} of ${name(stage)}`;
    const how =
      answers === undefined || answers.length === 0
        ? ""
        : ` with ${answers.join(" or ")}`;
    return `answers ${where} in ${factory}${how}`;
  });
  const accept = delegate.accept.map(
    (factory) => `accepts changed files in ${factory}`,
  );
  const commands = delegate.commands.map((rule) => {
    // `retry and say`, and `retry, cancel and say`.
    const names = rule.commands.join(", ").replace(/, ([^,]*)$/, " and $1");
    return `runs ${names} in ${rule.factory}`;
  });
  const rules = [...gates, ...accept, ...commands];
  return rules.length === 0 ? "No rule: it may do nothing" : rules.join("; ");
}

/** `3h ago`, and `now` or `yesterday` as they are. */
export function sinceWords(at: string, now: string): string {
  const ago = agoText(at, now);
  return /\d[a-z]$/.test(ago) ? `${ago} ago` : ago;
}

/** The runner in a few words. */
export function runnerWords(doctor: DoctorData): string {
  const { runner, now } = doctor;
  if (!runner.alive) return "Not running";
  const since =
    runner.startedAt === undefined
      ? ""
      : ` · started ${sinceWords(runner.startedAt, now)}`;
  return `pid ${runner.pid ?? "unknown"}${since}`;
}

/** How the agent of workers that name none was chosen. */
export function harnessWords(doctor: DoctorData): string {
  const { harness } = doctor;
  if (harness === undefined) return "";
  switch (harness.source) {
    case "configured":
      return `${harness.type}, set in the machine config`;
    case "env":
      return `${harness.type}, named by ${harness.by ?? "a variable"}`;
    case "detected":
      return `${harness.type}, found set up${harness.by === undefined ? "" : ` by ${harness.by}`}`;
    case "default":
      return `${harness.type}, the default: none was found set up`;
  }
}
