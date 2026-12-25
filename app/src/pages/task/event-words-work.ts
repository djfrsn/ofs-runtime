/** The words of the events of the work itself: sessions and turns, checks and commands, delivery, scores, review and proof. */
import { moneyText } from "../../kit/format.ts";
import {
  callText,
  type EventRow,
  type Payload,
  type Say,
  exit,
  failed,
  good,
  list,
  num,
  obj,
  plain,
  plural,
  quiet,
  shortCommit,
  sizeText,
  str,
  text,
  textRef,
  took,
  usageText,
  who,
} from "./event-parts.ts";
import { STEPPED_IN, stepInSays } from "./step-in-words.ts";

/** What a turn was asked for, by its kind. */
function turnKind(p: Payload): string {
  switch (str(p["kind"])) {
    case "edge":
      return "picks an edge";
    case "gate":
      return `decides gate ${str(p["gate"]) ?? ""}`.trim();
    case "judge":
      return "judges the work";
    default:
      return "the stage's work";
  }
}

function turnCompleted(p: Payload): EventRow {
  const usage = obj(p["usage"]);
  const cost = num(usage["costUsd"]);
  const calls = num(p["toolCalls"]);
  return {
    ...plain(
      "worker",
      { strong: "Agent turn" },
      ` · ${turnKind(p)} · attempt ${num(p["attempt"]) ?? 1}`,
      ...quiet(
        calls === undefined ? undefined : plural(calls, "tool call"),
        usageText(num(usage["inputTokens"]), num(usage["outputTokens"])),
        cost === undefined ? undefined : moneyText(cost),
        took(p["durationMs"]),
      ),
    ),
    quote: textRef(p["reply"]).preview,
    texts: [
      ...text("Show prompt", "payload.prompt", p["prompt"]),
      ...text("Show reply", "payload.reply", p["reply"]),
    ],
  };
}

function checkRan(p: Payload, of: string): EventRow {
  const passed = p["passed"] === true;
  const row = passed ? good : failed;
  return {
    ...row(
      passed ? "check" : "cross",
      of,
      { code: str(p["command"]) ?? str(p["name"]) ?? "check" },
      " ",
      passed
        ? { ok: "passed" }
        : { fail: p["timedOut"] === true ? "timed out" : "failed" },
      ...quiet(
        passed || p["timedOut"] === true ? undefined : exit(p),
        took(p["durationMs"]),
      ),
    ),
    texts: text("Show output", "payload.output", p["output"]),
  };
}

function commandEnded(p: Payload, what: string): EventRow {
  const ok = str(p["result"]) === "success" || num(p["exitCode"]) === 0;
  const row = ok ? good : failed;
  return {
    ...row(
      ok ? "check" : "cross",
      `${what} `,
      ok ? { ok: "ended" } : { fail: str(p["result"]) ?? "failed" },
      // Of one that succeeded there is no more to say, but for how long it kept the task waiting.
      ...quiet(
        ok ? undefined : exit(p),
        ok && (num(p["durationMs"]) ?? 0) < 1000
          ? undefined
          : took(p["durationMs"]),
        str(p["reason"]),
      ),
    ),
    texts: text("Show output", "payload.output", p["output"]),
  };
}

/** What a guarantees checker found (docs/guarantees.md): how many of each, or why there is none. */
function findingsRecorded(p: Payload): EventRow {
  const name = str(p["name"]);
  const unreadable = str(p["unreadable"]);
  if (unreadable !== undefined)
    return plain(
      "info",
      "Guarantees could not be read",
      ...quiet(name, unreadable),
    );
  const errors = list(p["errors"]).map(str);
  if (errors.length > 0)
    return plain(
      "info",
      "Guarantees were not checked",
      ...quiet(name, ...errors),
    );
  const statuses = list(p["findings"]).map((found) =>
    str(obj(found)["status"]),
  );
  const count = (status: string) =>
    statuses.filter((found) => found === status).length;
  const broken = count("broken");
  const unknown = count("error");
  const row = broken > 0 ? failed : unknown > 0 ? plain : good;
  return row(
    broken > 0 ? "cross" : unknown > 0 ? "info" : "check",
    `Guarantees: ${count("kept")} kept`,
    broken > 0 ? { fail: `, ${broken} broken` } : undefined,
    unknown > 0 ? `, ${unknown} with an error` : undefined,
    ...quiet(name),
  );
}

export const SAYS_WORK = {
  "task.intervened": (p) => {
    const kind = str(p["kind"]) ?? "";
    const known = stepInSays(kind);
    const { icon, title } = known ?? STEPPED_IN;
    return {
      ...plain(
        icon,
        { strong: title },
        ...quiet(
          known === undefined ? kind : undefined,
          str(obj(p["actor"])["name"]) ?? str(p["by"]),
        ),
      ),
      quote: str(p["text"]),
    };
  },
  "proof.agent_evidence.ignored": (p) =>
    plain(
      "info",
      "Evidence the agent gave was not used",
      ...quiet(str(p["reason"])),
    ),
  "session.started": (p) =>
    plain(
      "worker",
      p["replayed"] === true
        ? "Session started, the conversation replayed into it"
        : "Session started",
      ...quiet(str(p["sessionKey"])),
    ),
  "session.resumed": (p) =>
    plain("worker", "Session resumed", ...quiet(str(p["sessionKey"]))),
  "session.configured": (p) =>
    plain(
      "worker",
      "Session configured",
      ...quiet(
        str(p["action"]),
        p["configured"] === false ? "its settings were refused" : undefined,
      ),
    ),
  "turn.started": (p, event) =>
    plain(
      "worker",
      { strong: "Agent turn asked" },
      ` · ${turnKind(p)} · attempt ${num(p["attempt"]) ?? 1}`,
      ...quiet(
        event.worker,
        [str(event["adapter"]), event.model].filter(Boolean).join(" / "),
      ),
    ),
  "turn.completed": turnCompleted,
  "turn.limited": (p) =>
    plain(
      "clock",
      p["refused"] === true
        ? "Waiting: the agent refused the turn for its usage limit"
        : "Waiting: the turn was not asked, its agent is at its usage limit",
      ...quiet(str(p["harness"]), str(p["what"])),
    ),
  "turn.corrected": (p) =>
    plain(
      "info",
      `Turn #${num(p["seq"]) ?? "?"} corrected: it ran on `,
      { code: str(p["model"]) ?? "?" },
      ...quiet(str(p["source"]), str(obj(p["actor"])["name"])),
    ),
  "message.sent": (p) => ({
    ...plain(
      "send",
      { strong: "Message" },
      ` from ${str(obj(p["actor"])["name"]) ?? str(p["by"]) ?? "somebody"}`,
      str(p["to"]) && ` to ${str(p["to"])}`,
    ),
    // What was said is what the row is for: whole, where another kind shows its first words.
    quote: str(p["text"]),
  }),
  "message.delivered": (p) =>
    plain(
      "check",
      `${plural(Math.max(1, list(p["messages"]).length), "message")} delivered ${str(p["duringTurnAt"]) === undefined ? "with the turn's prompt" : "during the turn"}`,
    ),
  "work.waited": (p) =>
    plain(
      "clock",
      "Waited for the machine's work pool",
      ...quiet(took(p["waitedMs"]), str(p["name"])),
    ),
  "findings.recorded": findingsRecorded,
  "permission.decided": (p) => {
    const denied = str(p["decision"]) === "denied";
    const tool = str(p["tool"]) ?? str(p["toolKind"]);
    const what = {
      code: callText(tool, str(p["command"])) ?? "a request",
    };
    return denied
      ? failed(
          "lock",
          { fail: "Denied" },
          " ",
          what,
          ...quiet(str(p["reason"])),
        )
      : plain("code", "Asked for ", what);
  },
  "output.accepted": (p) =>
    plain(
      "file",
      "Outputs accepted",
      ...quiet(Object.keys(obj(p["outputs"])).join(", ")),
    ),
  "slot.waited": (p) =>
    plain("clock", "Waited for a run slot", ...quiet(took(p["waitedMs"]))),
  "output.rejected": (p) =>
    failed(
      "cross",
      { fail: "Output rejected" },
      ...quiet(`attempt ${num(p["attempt"]) ?? 1}`, str(p["reason"])),
    ),
  "check.ran": (p) => checkRan(p, ""),
  "bench.setup.ran": (p) =>
    commandEnded(
      p,
      `Benchmark setup step ${str(p["step"]) ?? ""} (${str(p["copy"]) ?? ""} copy)`,
    ),
  "bench.check.ran": (p) => checkRan(p, "Benchmark check "),
  "bench.trial.ended": (p) =>
    plain(
      "info",
      `Benchmark trial ${str(p["configuration"]) ?? ""} #${num(p["trial"]) ?? 1}: ${str(p["outcome"]) ?? "ended"}`,
      ...quiet(str(p["reason"])),
    ),
  "command.started": (p) =>
    plain("play", "Command started ", { code: str(p["command"]) ?? "" }),
  "command.ended": (p) => commandEnded(p, "Command"),
  "command.retry_scheduled": (p) =>
    plain(
      "clock",
      "Waiting to try the command again",
      ...quiet(str(p["note"])),
    ),
  "setup.ran": (p) => commandEnded(p, `Setup step ${str(p["step"]) ?? ""}`),
  "finally.started": (p) =>
    plain("play", "Closing step ", { code: str(p["step"]) ?? "" }, " started"),
  "finally.ended": (p) =>
    commandEnded(p, `Closing step ${str(p["step"]) ?? ""}`),
  "finally.owed": (p) =>
    plain(
      "clock",
      "Closing steps owed",
      ...quiet(list(p["steps"]).map(String).join(", ")),
    ),
  "finally.not_run": (p) =>
    failed(
      "warning",
      { fail: "Closing steps were not started" },
      ...quiet(list(p["steps"]).map(String).join(", "), str(p["reason"])),
    ),
  "document.attached": (p) =>
    plain(
      "file",
      "Document ",
      { code: str(p["name"]) ?? "" },
      " attached",
      ...quiet(
        num(p["version"]) === undefined
          ? undefined
          : `version ${num(p["version"])}`,
        str(p["kind"]),
        num(p["size"]) === undefined
          ? undefined
          : sizeText(num(p["size"]) ?? 0),
      ),
    ),
  "document.not_found": (p) =>
    plain(
      "file",
      "Listed as a document and not there",
      ...quiet(list(p["paths"]).map(String).join(", ")),
    ),
  "document.refused": (p) =>
    failed(
      "warning",
      { fail: "Document not attached" },
      " ",
      { code: str(p["path"]) ?? "" },
      ...quiet(str(p["reason"])),
    ),
  "deliver.started": (p) =>
    plain(
      "outside",
      "Delivery started to ",
      { code: str(p["repository"]) ?? "" },
      ...quiet(
        str(p["branch"]) && `${str(p["branch"])} → ${str(p["base"]) ?? "?"}`,
      ),
    ),
  "deliver.pushed": (p) =>
    plain("outside", "Pushed ", { code: str(p["branch"]) ?? "" }, " at ", {
      code: shortCommit(str(p["commit"]) ?? ""),
    }),
  "deliver.pull_request": (p) =>
    good(
      "trigger",
      `Pull request #${num(p["number"]) ?? "?"} ${str(p["action"]) ?? "opened"}`,
      ...quiet(p["draft"] === true ? "draft" : undefined, str(p["base"])),
    ),
  "deliver.failed": (p) =>
    failed(
      "cross",
      { fail: "Delivery failed" },
      ...quiet(str(p["cause"]), str(p["reason"])),
    ),
  "deliver.nothing": (p) =>
    plain(
      "trigger",
      "Nothing to deliver: the work is on ",
      { code: str(p["base"]) ?? "the target" },
      " as ",
      { code: shortCommit(str(p["commit"]) ?? "") },
    ),
  "deliver.synced": (p) =>
    plain(
      "trigger",
      "Synced with ",
      { code: str(p["base"]) ?? "the target" },
      ...quiet(str(p["outcome"]), str(p["reason"])),
    ),
  "deliver.stack_linked": (p) =>
    plain("trigger", "Stack linked", ...quiet(str(p["result"]))),
  "deliver.stack_skipped": (p) =>
    plain("trigger", "Stack skipped", ...quiet(str(p["reason"]))),
  "deliver.stack_failed": (p) =>
    failed(
      "cross",
      { fail: "Stack failed" },
      ...quiet(str(p["cause"]), str(p["reason"])),
    ),
  "deliver.artifact_published": (p) =>
    plain(
      "file",
      "Published ",
      { code: str(p["name"]) ?? "" },
      " on the pull request",
      ...quiet(str(p["kind"]), str(p["result"])),
    ),
  "deliver.artifact_skipped": (p) =>
    plain(
      "file",
      "Did not publish ",
      { code: str(p["name"]) ?? "" },
      ...quiet(str(p["cause"]), str(p["reason"])),
    ),
  "score.recorded": (p) =>
    plain(
      "eye",
      `Score ${str(p["scorer"]) ?? ""}: ${str(p["label"]) ?? ""}`,
      ...quiet(
        num(p["score"]) === undefined ? undefined : String(num(p["score"])),
        p["passed"] === true
          ? "pass"
          : p["passed"] === false
            ? "fail"
            : undefined,
        str(p["reason"]),
      ),
    ),
  "score.rejected": (p) =>
    failed(
      "cross",
      { fail: "Judge answer rejected" },
      ...quiet(str(p["scorer"]), `attempt ${num(p["attempt"]) ?? 1}`),
    ),
  "score.failed": (p) =>
    failed(
      "cross",
      { fail: "No score" },
      ...quiet(str(p["scorer"]), str(p["reason"])),
    ),
  "risk.computed": (p) =>
    plain(
      "info",
      "Risk tier ",
      { strong: str(p["tier"]) ?? "unknown" },
      ...quiet(list(p["reasons"]).map(String).join("; ")),
    ),
  "review.assigned": (p) =>
    plain(
      "eye",
      "Reviewer ",
      {
        code: [str(p["adapter"]), str(p["model"])].filter(Boolean).join(" · "),
      },
      ...quiet(
        str(p["role"]) && `role ${str(p["role"])}`,
        str(p["independence"]),
        p["escalated"] === true ? "escalated" : undefined,
      ),
    ),
  "review.skipped": (p) =>
    plain(
      "eye",
      "Review skipped",
      ...quiet(str(p["tier"]) && `risk ${str(p["tier"])}`, str(p["reason"])),
    ),
  "review.posted": (p) =>
    plain(
      "eye",
      "Review posted",
      ...quiet(
        str(p["event"]),
        num(p["comments"]) === undefined
          ? undefined
          : plural(num(p["comments"]) ?? 0, "comment"),
      ),
    ),
  "criteria.proposed": (p) =>
    plain(
      "file",
      `Criteria proposed: ${plural(list(p["criteria"]).length, "criterion").replace("criterions", "criteria")}`,
    ),
  "proof.plan.recorded": (p) =>
    plain(
      "file",
      `Proof plan recorded: ${plural(list(obj(p["plan"])["criteria"]).length, "criterion").replace("criterions", "criteria")}`,
      ...quiet(str(p["gate"]) && `approved at gate ${str(p["gate"])}`),
    ),
  "proof.plan.approved": (p) =>
    good(
      "check",
      "Proof plan approved",
      ...quiet(str(p["gate"]) && `gate ${str(p["gate"])}`, who(p)),
    ),
  "proof.evidence.collected": (p) => {
    const proven = str(p["status"]) === "passed";
    return (proven ? good : plain)(
      proven ? "check" : "info",
      "Criterion ",
      { code: str(p["criterion"]) ?? "" },
      `: ${(str(p["status"]) ?? "").replace("_", " ")}`,
      ...quiet(str(p["type"]), str(p["reason"])),
    );
  },
  "proof.tamper.flagged": (p) =>
    failed(
      "warning",
      { fail: "Tamper flag" },
      ": test file ",
      { code: str(p["file"]) ?? "" },
      ` ${str(p["change"]) ?? "changed"}`,
    ),
} satisfies Readonly<Record<string, Say>>;
