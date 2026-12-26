/** The words of the events of a task's course: the task, its factory and runner, stages, edges, gates, complaints and proposed improvements. */
import {
  type Say,
  worded,
  failed,
  good,
  list,
  num,
  obj,
  plain,
  plural,
  quiet,
  ranOn,
  shortCommit,
  stageOf,
  str,
  textRef,
  who,
} from "./event-parts.ts";
import { stageLook } from "./stage-look.ts";

/** An agent as an event names it: its harness and its model. */
const named = (agent: unknown) =>
  ranOn(str(obj(agent)["harness"]), str(obj(agent)["model"]));

const HOW = new Map([
  ["code", "by a rule"],
  ["output", "by an output"],
  ["limit", "by a limit"],
]);

/**
 * How a mark's result is drawn. It is said of a commit, maybe long after the task's end, so a red
 * one is no failure of this task's run.
 */
const MARK_LOOK = new Map(
  Object.entries({
    green: { say: good, icon: "check" as const },
    red: { say: plain, icon: "cross" as const },
  }),
);

/** How many visits the limit counts, when a round the target caused left some out. */
const toward = (counted: unknown): string | undefined =>
  num(counted) === undefined
    ? undefined
    : `${num(counted)} count toward the limit`;

export const SAYS_FLOW = {
  "task.created": (p) => ({
    ...plain(
      "play",
      "Task created",
      ...(str(p["entryStage"]) === undefined
        ? []
        : [" at stage ", { stage: str(p["entryStage"]) ?? "" }]),
      ...quiet(str(p["risk"]) && `declared risk ${str(p["risk"])}`),
    ),
    quote: textRef(p["request"]).preview,
  }),
  "task.completed": () => good("done", "Task completed"),
  "task.failed": (p) =>
    failed(
      "cross",
      { fail: "Task failed" },
      str(p["step"]) && ` in ${str(p["step"])}`,
      ...quiet(str(p["reason"])),
    ),
  "task.cancelled": (p) =>
    plain("cross", "Task cancelled", ...quiet(who(p), str(p["reason"]))),
  "task.paused": (p) =>
    plain(
      "hand",
      str(p["how"]) === "stop" ? "Task stopped" : "Task paused",
      ...quiet(who(p), str(p["note"])),
    ),
  "task.resumed": (p) =>
    plain("play", "Task resumed", ...quiet(who(p), str(p["note"]))),
  "task.retried": (p) =>
    plain("play", "Task retried", ...quiet(who(p), str(p["note"]))),
  "task.reopened": (p) => ({
    ...plain(
      "play",
      { strong: `Round ${num(p["round"]) ?? 2}` },
      " began: task opened again",
      ...(str(p["from"]) === undefined
        ? []
        : [" at stage ", { stage: str(p["from"]) ?? "" }]),
      ...quiet(who(p), str(obj(p["check"])["name"])),
    ),
    quote: str(p["reason"]),
  }),
  "task.resolved": (p) =>
    plain("check", "Task marked resolved", ...quiet(who(p), str(p["note"]))),
  // A check that found a problem speaks of the change, not of this task's run: the row stays plain.
  "qa.recorded": (p) => {
    const found = list(p["findings"]).map((one) => str(obj(one)["what"]));
    const result = (str(p["result"]) ?? "").replace("-", " ");
    return {
      ...(result === "accepted" ? good : plain)(
        "eye",
        "Checked after the merge: ",
        { strong: result },
        ...quiet(
          `cycle ${num(p["cycle"]) ?? 1}`,
          p["replaces"] === undefined
            ? undefined
            : p["compared"] === true
              ? "compared with the review"
              : "corrected",
          str(p["fix"]) && `task ${str(p["fix"])} started for it`,
          str(obj(p["actor"])["name"]) ?? str(p["by"]),
        ),
      ),
      quote: found.length === 0 ? str(p["note"]) : found.join(" · "),
    };
  },
  "qa.asked": (p) =>
    plain(
      "info",
      "Asked to check the merged change of task ",
      { code: str(p["task"]) ?? "" },
      ...quiet(who(p)),
    ),
  "mark.given": (p) => {
    const result = str(p["result"]) ?? "";
    const { say = plain, icon = "cross" } = MARK_LOOK.get(result) ?? {};
    return say(
      icon,
      "Mark ",
      { strong: str(p["mark"]) ?? "" },
      ` ${result} for commit `,
      { code: shortCommit(str(p["commit"]) ?? "") },
      ...quiet(str(p["reason"]), who(p)),
    );
  },
  "mark.try_suggested": (p) =>
    plain("info", "To try once it is released: ", str(p["text"]) ?? ""),
  "task.renamed": (p) =>
    str(p["name"]) === undefined
      ? plain("edit", "The task's name was taken away", ...quiet(who(p)))
      : plain("edit", "Task renamed: ", str(p["name"]) ?? "", ...quiet(who(p))),
  "branch.making": (p) =>
    plain(
      "play",
      "Making the branch ",
      { code: str(p["branch"]) ?? "" },
      ...quiet(str(p["from"]) && `from ${str(p["from"])}`),
    ),
  "branch.chosen": (p) =>
    plain(
      "info",
      "Branch chosen: ",
      str(p["branch"]) === undefined
        ? "the factory's"
        : { code: str(p["branch"]) ?? "" },
      ...quiet(
        str(p["from"]) && `new, from ${str(p["from"])}`,
        str(p["why"]) ?? str(p["problem"]),
      ),
    ),
  "task.near_match": (p) => {
    const refused = p["kind"] === "refused";
    return plain(
      refused ? "cross" : "info",
      refused ? "Near match refused: " : "Near match found: ",
      { code: shortCommit(str(p["commit"]) ?? "") },
      ...(refused
        ? quiet(who(p), str(p["note"]))
        : quiet(`${num(p["matching"]) ?? 0} of ${num(p["total"]) ?? 0} lines`)),
    );
  },
  "task.override": (p) =>
    plain("edit", "Task overridden by hand", ...quiet(who(p), str(p["text"]))),
  "factory.changed": (p) =>
    failed(
      "warning",
      "The factory's files changed; the task was held",
      ...quiet(str(p["reason"])),
    ),
  "factory.continued": () =>
    plain("info", "The factory's files changed; the task went on as it began"),
  "factory.accepted": (p) =>
    plain("check", "The changed factory was accepted", ...quiet(who(p))),
  "factory.digest_recorded": () => plain("info", "Factory digest recorded"),
  "runner.started": (p) =>
    plain(
      "power",
      "Runner started",
      ...quiet(p["takeover"] === undefined ? undefined : "took over a lease"),
    ),
  "runner.stopped": (p) =>
    plain("power", "Runner stopped", ...quiet(str(p["status"]))),
  "runner.handover": (p) =>
    plain(
      "power",
      p["died"] === undefined
        ? "Another runner took over"
        : "The runner that took over died; the one before it goes on",
      ...quiet(
        `version ${str(obj(p["from"])["version"])} to ${str(obj(p["to"])["version"])}`,
      ),
    ),
  error: (p) =>
    failed(
      "warning",
      { fail: "Error" },
      str(p["during"]) && ` during ${str(p["during"])}`,
      ...quiet(str(p["message"])),
    ),
  "work.stopped": (p) =>
    plain(
      "cross",
      `Stopped during ${str(p["during"]) ?? "work"}`,
      ...quiet(
        str(p["reason"]) === "cancelled"
          ? "the task was cancelled"
          : str(p["reason"]) === "quit"
            ? "the runtime was told to quit"
            : str(p["reason"]) === "stopped"
              ? "the task was stopped"
              : str(p["reason"]),
      ),
    ),
  "scope.entered": (p) =>
    plain("stage", "Scope ", { stage: str(p["scope"]) ?? "" }, " entered"),
  "scope.left": (p) =>
    plain(
      "stage",
      "Scope ",
      { stage: str(p["scope"]) ?? "" },
      " reached its end",
    ),
  "visit.counted": (p, event) =>
    plain(
      "info",
      `Visit ${num(p["visit"]) ?? 1}${num(p["maxVisits"]) === undefined ? "" : ` of ${num(p["maxVisits"])}`} to `,
      stageOf(event),
      ...quiet(
        p["targetMoved"] === true
          ? "not counted toward the limit: the target moved"
          : undefined,
        p["atLimitGate"] === true ? "allowed at the visit limit" : undefined,
        p["afterRetry"] === true ? "allowed by the retry" : undefined,
        toward(p["towardLimit"]),
      ),
    ),
  "visit.limit": (p, event) =>
    failed(
      "warning",
      { fail: "Visit limit" },
      ": ",
      stageOf(event),
      ` would be visit ${num(p["visit"]) ?? "?"} of ${num(p["maxVisits"]) ?? "?"}`,
    ),
  "stage.started": (p, event) => {
    const look = stageLook(event.stage ?? "");
    const base = str(p["baseCommit"]);
    return {
      icon: look.icon,
      tone: "stage",
      hue: look.hue,
      words: worded(
        "Stage ",
        stageOf(event),
        ` entered · visit ${num(p["visit"]) ?? 1}`,
        base === undefined ? undefined : " · base ",
        base === undefined ? undefined : { code: shortCommit(base) },
      ),
    };
  },
  "stage.ended": (p, event) => {
    const head = str(p["headCommit"]);
    return plain(
      "stage",
      "Stage ",
      stageOf(event),
      ` ended · visit ${num(p["visit"]) ?? 1}`,
      ...(head === undefined ? [] : [" · head ", { code: shortCommit(head) }]),
    );
  },
  "workspace.prepared": (p) =>
    plain(
      "file",
      list(p["repos"]).length === 0
        ? "Workspace prepared as a plain folder"
        : "Workspace prepared",
      ...quiet(
        list(p["repos"])
          .map((repo) => str(obj(repo)["repository"]))
          .filter(Boolean)
          .join(", "),
      ),
    ),
  "workspace.committed": (p) => {
    const count = num(p["pathCount"]) ?? list(p["paths"]).length;
    return plain(
      "trigger",
      `Committed ${plural(count, "file")} in `,
      { code: str(p["repository"]) ?? "the workspace" },
      " as ",
      { code: shortCommit(str(p["commit"]) ?? "") },
    );
  },
  "workspace.lock_removed": (p) =>
    plain(
      "file",
      "Removed a git lock that a killed command left: ",
      { code: str(p["file"]) ?? "" },
      ...quiet(str(p["reason"])),
    ),
  "edge.chosen": (p, event) =>
    plain(
      "more",
      { stage: str(p["from"]) ?? "start" },
      " → ",
      { stage: str(p["to"]) ?? "end" },
      ...quiet(
        `chosen ${
          str(p["how"]) === "model"
            ? `by ${event.worker ?? "the worker"}`
            : (HOW.get(str(p["how"]) ?? "") ?? "")
        }`.trim() + (str(p["reason"]) ? `: ${str(p["reason"])}` : ""),
        p["kickback"] === true ? "sent back" : undefined,
      ),
    ),
  "edge.rejected": (p) =>
    failed(
      "cross",
      { fail: "Edge answer rejected" },
      ...quiet(`attempt ${num(p["attempt"]) ?? 1}`, str(p["reason"])),
    ),
  "gate.evaluated": (p) =>
    plain(
      "hand",
      "Gate ",
      { code: str(p["gate"]) ?? "" },
      p["open"] === true ? " opens" : " stays closed",
      ...quiet(str(p["reason"])),
    ),
  "gate.rejected": (p) =>
    failed(
      "cross",
      { fail: "Gate decision rejected" },
      ...quiet(
        str(p["gate"]),
        `attempt ${num(p["attempt"]) ?? 1}`,
        str(p["reason"]),
      ),
    ),
  "gate.opened": (p) => ({
    ...plain(
      "hand",
      "Gate ",
      { code: str(p["gate"]) ?? "" },
      " opened",
      ...quiet(
        str(p["mode"]) === "requested" ? "asked for by the stage" : undefined,
      ),
    ),
    quote: str(p["question"]) ?? textRef(p["prompt"]).preview,
  }),
  "gate.answered": (p) =>
    plain(
      "hand",
      "Gate answered: ",
      { strong: str(p["choice"]) ?? "in words" },
      ...quiet(who(p), str(p["text"])),
    ),
  "gate.answer_rejected": (p) =>
    failed(
      "hand",
      { fail: "An answer was not taken" },
      ...quiet(str(p["reason"]), who(p)),
    ),
  "gate.reopened": (p) =>
    failed(
      "hand",
      "Gate ",
      { code: str(p["gate"]) ?? "" },
      " is open again",
      ...quiet(str(p["reason"])),
    ),
  "gate.resumed": (p) =>
    plain(
      "hand",
      "Gate ",
      { code: str(p["gate"]) ?? "" },
      " answered; the task continues",
    ),
  "agent.passed_over": (p, event) => {
    const worker = event.worker ?? "the worker";
    const waits = p["takes"] === undefined;
    return plain(
      waits ? "clock" : "info",
      ...(waits
        ? [`Waiting: no agent may do the work of ${worker}`]
        : [`${worker} runs on `, named(p["takes"])]),
      { quiet: " · passed over " },
      ...list(p["passed"]).flatMap((agent, at) =>
        at === 0 ? [named(agent)] : [{ quiet: ", " }, named(agent)],
      ),
      ...quiet(str(p["reason"])),
    );
  },
  "gate.noted": (p) =>
    plain(
      "hand",
      "Note on gate ",
      { code: str(p["gate"]) ?? "" },
      ...quiet(who(p), str(p["text"])),
    ),
  "gate.note_cleared": (p) =>
    plain("hand", "Note withdrawn from gate ", { code: str(p["gate"]) ?? "" }),
  "complaint.reported": (p) => ({
    ...plain(
      "info",
      { strong: "Slowed down" },
      ...quiet(str(p["cost"]), str(p["how"])),
    ),
    quote: str(p["what"]),
  }),
  "complaint.dismissed": (p) =>
    plain(
      "info",
      "Complaints ",
      { code: str(p["group"]) ?? "" },
      " dismissed",
      ...quiet(who(p), str(p["reason"])),
    ),
  "complaint.taken_out": (p) =>
    plain(
      "info",
      "Complaint taken out of ",
      { code: str(p["from"]) ?? "" },
      ...quiet(who(p)),
    ),
  "complaint.sort_started": (p) =>
    plain(
      "info",
      "Sorting the factory's complaints",
      ...quiet(`${list(p["complaints"]).length} new`),
    ),
  "complaint.sorted": (p) =>
    plain(
      "info",
      "The factory's complaints sorted",
      ...quiet(plural(list(p["groups"]).length, "group")),
    ),
  "complaint.sort_failed": (p) =>
    plain(
      "info",
      "The factory's complaints not sorted",
      ...quiet(str(p["reason"])),
    ),
  "complaint.fix_started": (p) =>
    plain(
      "play",
      "Started to fix complaints ",
      { code: str(p["group"]) ?? "" },
      ...quiet(who(p)),
    ),
  "improvement.asked": (p) =>
    plain(
      "info",
      "Asked to propose an improvement: ",
      str(p["problem"]),
      ...quiet(plural(list(p["evidence"]).length, "signal"), who(p)),
    ),
  "improvement.proposed": (p) => ({
    ...plain(
      "info",
      str(p["kind"]) === "nothing"
        ? { strong: "Found nothing in common" }
        : { strong: "Proposed an improvement" },
      ...quiet(str(p["title"])),
    ),
    quote: str(p["finding"]),
  }),
  "improvement.approved": (p) =>
    good(
      "play",
      "Proposal approved, started task ",
      { code: str(p["task"]) ?? "" },
      ...quiet(p["changed"] === true ? "with a changed request" : undefined),
    ),
  "task.from_proposal": (p) =>
    plain("info", "Started from proposal ", {
      code: str(p["proposal"]) ?? "",
    }),
  "step.committed": (p) =>
    plain(
      "info",
      "Step committed: ",
      { code: str(p["step"]) ?? "" },
      ` → ${str(p["status"]) ?? ""}`,
    ),
} satisfies Readonly<Record<string, Say>>;
