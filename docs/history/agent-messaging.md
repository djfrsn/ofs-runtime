# Agent messaging: a design proposal

> **History.** A proposal of 2026-12-18 that the owner decided against, moved here from
> `docs/design/` on 2026-12-25 as it stood. It describes the code after `v0.2.1`. What was built
> of the narrower idea, a person who writes to a running worker, is in
> [`execution.md`](../execution.md#a-persons-message-to-a-running-task); what is left of it is in the
> [roadmap](../roadmap.md).

**Status: not planned.** The owner read this proposal and decided against messages between
agents for now, design A included. What is taken from it is narrower: a thread per agent run that
a person writes into, in the [roadmap](../roadmap.md) under "follow-ups". The findings about the
adapters and the protocols stand as reference.

This is a proposal; the owner decides. Nothing in it is built. It describes the code as it is on
`main` after `v0.2.1`, and names a file and a symbol, not a line.

Every claim says how it is known: **(read)** in a source, **(ran)** on the machine used for this
research, or **(inferred)**. The sources and what was not verified are listed at the end.

## Summary and recommendation

Workers in this runtime never talk to each other. The runtime carries a stage's outputs into the
next prompt, the worktree carries the code, and a worker reaches a person only through a gate.
Warp's hosted product documents an inbox per agent instead. Measured against the six goals that
documentation gives for it, this runtime already meets most of them in another form, because the
runtime, not an agent, drives every step. The real gap is narrow: a worker can ask a question only
where the blueprint declares a gate, and only a person can answer it.

**Recommendation.** Build the smallest design, **A: questions**. A worker ends its turn with a
question for the worker that drives its scope (the foreman, in the root scope). The runtime runs
one turn on that worker's own conversation. The answer goes back into the asking worker's
conversation, or the foreman passes the question to a person through a gate the stage declares.
Build it with the turn protocol the executor already has for `needs_gate`, not with a tool whose
call stays open. Do not build B (a mailbox with tools) or C (waiting calls and parallel workers)
now. Schedule A as the first slice after 0.3. If the owner wants it sooner, the earliest safe
point is after 0.2.4, because A rests on gates whose answer must come from the log (item E5 of
the [roadmap](../roadmap.md)).

The dogfood record lists its frictions, and none is a worker that had no way to ask
([`dogfood.md`](../dogfood.md), read). So A is the right first step if the owner wants the
feature, and "not yet" is a defensible answer too. Decision 1 below asks exactly that.

**Where this departs from the working assumption.** The assumption was: tools over MCP in each
ACP session, and an "ask and wait" in which the sender's tool call stays open while the runtime
runs a turn on the recipient. Three findings speak against the waiting call, and one against
tools as the first step:

- Codex cuts an MCP tool call after 60 seconds by default, and its ACP adapter passes no other
  limit (read; not tried). A turn on another worker rarely fits.
- OpenCode attaches a client's MCP server to the directory, not to the session (read). Two
  workers in one worktree share it, so a tool cannot tell who calls.
- A waiting call needs two turns at once in one task. The executor does one thing per step, and a
  turn that was in flight at a crash is asked again (read).
- A question that may go on to a person cannot be a waiting call at all: the answer can take
  hours. The turn has to end anyway.

The assumption holds where it matters for a later design: all three adapters accept an MCP server
named by the client and ask it for its tools (ran).

## Product goals

These are the purposes Warp's documentation gives for its agent messaging, in this document's
words. Each design below is judged against them.

1. **Three purposes.** Split work so that parts run at the same time; hand a part to a
   specialised agent; have one agent check another's output.
2. **Mixed agents and locations.** A coordinating agent on one agent program works with agents on
   another, through the same inbox, wherever each one runs.
3. **No polling.** The coordinator learns that another agent finished, failed or is blocked when
   it happens, without asking again and again.
4. **Follow-ups without starting over.** An agent that has finished can still be addressed, and
   takes a new message with its earlier conversation intact.
5. **Explicit hand-offs.** Decisions, results and questions are sent as messages. No agent
   assumes another has read its conversation.
6. **In a factory.** The foreman passes a worker's questions to the person and the answers back,
   and sends revisions into the worker's existing conversation.

### What the runtime does today, without messaging

| Goal | Today | Where | Gap |
| --- | --- | --- | --- |
| 1, delegate | A stage names its worker; a stage with another worker than its scope is a child run. | `stepEnter` in [`executor.ts`](../../src/exec/executor.ts) (read) | None. |
| 1, verify | A review stage gets the most independent reviewer, in a new session, with a prompt the runtime builds. | [`policy.ts`](../../src/review/policy.ts), [`prompt.ts`](../../src/review/prompt.ts), [`review.md`](../review.md) (read) | None, by design. See the conflict below. |
| 1, parallel | Several tasks run at once, each in its own worktree, within `limits.parallelRuns`. Inside one task there is one stage at a time. | [`machine.ts`](../../src/runtime/machine.ts), [`worktrees.ts`](../../src/registry/worktrees.ts) (read) | No parallel work inside one task. The roadmap lists it under "Not planned". |
| 2, mixed agents | Each worker runs on the adapter its role maps to. The runtime passes outputs between them, whatever the adapter. | `builtinAdapters` in [`adapters.ts`](../../src/harness/adapters.ts), [`roles.ts`](../../src/review/roles.ts) (read) | None for hand-offs. |
| 2, locations | One machine. A "location" here is a session, a task or a worktree. | [`architecture.md`](../architecture.md) (read) | Cloud and remote agents are out of scope (roadmap, "Not planned"). Messages between two tasks do not exist. |
| 3, no polling | No agent waits for another. The executor commits a step and takes the next one; a finished stage is followed by its edges at once. | `run` and `step` in [`executor.ts`](../../src/exec/executor.ts) (read) | None inside a task. Outside it there is one: an agent that uses `ofs mcp` reads `get_task` again to see progress ([`mcp.md`](../mcp.md), read), and in the dogfood record the coordinator polled the task list from a script (roadmap item U3). No design here closes that; it is a notification, not a message between workers. |
| 4, follow-ups | One conversation per task and worker. A later visit, a rejected result and a gate answer all continue it. After a restart the driver loads the session, or replays the transcript. | `workerKey` and `stageKey` in [`executor.ts`](../../src/exec/executor.ts); `openSession` in [`driver.ts`](../../src/harness/driver.ts); `replayContext` in [`prompts.ts`](../../src/exec/prompts.ts) (read) | Loading a session is verified for Claude only ([`harness.md`](../harness.md)). A completed task takes no follow-up. |
| 5, explicit hand-offs | Outputs are structured and validated. The next prompt holds them, with the gate answers. Check output and review findings go back as a follow-up prompt. | `contextSection` and `retryPrompt` in [`prompts.ts`](../../src/exec/prompts.ts) (read) | Outputs go to every later stage; none is addressed to one worker. |
| 6, questions to a person | A stage ends its turn with `needs_gate`; the gate opens; a person runs `ofs answer`; the same conversation continues with the answer. | `stepTurn` and `stepWait` in [`executor.ts`](../../src/exec/executor.ts); `afterGatePrompt` in [`prompts.ts`](../../src/exec/prompts.ts) (read) | Only a gate the stage declares can be asked for. No worker can answer a question that needs no person. |
| 6, revisions | An edge back to a stage enters it again in the worker's conversation. | `stageKey` in [`executor.ts`](../../src/exec/executor.ts) (read) | None. |

The runtime carries every hand-off itself, so goals 3, 4 and 5 hold without an inbox. What is
missing is a question a worker may ask without a declared gate (goal 6), a note addressed to one
worker (goal 5, small), and parallel work inside a task (goal 1).

### Conflicts between a goal and a guarantee

- **A writer and a critic that exchange messages, against the independent reviewer.** In Warp's
  critic pattern the two agents talk until the critic approves. Here a reviewer sees the request,
  the diff and the check results, and nothing the author wrote ([`review.md`](../review.md)).
  Resolution: a review stage takes no part in messaging, in any design. It cannot ask, and nothing
  is delivered to it. The loop exists as blueprint edges: the findings are structured outputs, the
  runtime gives them to the author, and `maxVisits` bounds the rounds. An author who thinks a
  finding is wrong has no channel to the reviewer; the path is a gate to a person.
- **A foreman that relays the person's answers, against the human-only gate channel.** In Warp
  the person answers in a conversation with the foreman, and the foreman passes it on. Here only
  `ofs answer` writes a gate answer ([`human.ts`](../../src/runtime/human.ts)). Resolution: the
  foreman decides only whether a question goes to a person. The runtime carries the person's
  words from the gate record to the worker. The foreman never retypes them.
- **Parallel work inside a task, against one writer in a worktree.** A task has one worktree per
  repository, and the roadmap does not plan more than one stage at a time. Resolution: only design
  C touches this, and it needs the owner to reverse that line.

## How a message can reach an agent

Workers are command-line agents. The runtime starts each one as a child process and prompts it
one turn at a time over ACP, the Agent Client Protocol ([`harness.md`](../harness.md)). They are
not servers. (Two protocols share the letters ACP; in this document ACP always means the Agent
Client Protocol.)

### An agent that is in the middle of a turn

There are three ways, not one.

1. **A tool the agent calls.** The client names an MCP server in `session/new`, and the agent
   connects to it. The ACP documentation says a client may do this to give tools to the model
   (read). The driver already sends a worker's `mcpServers` there (`toAcpMcpServers` in
   [`session-setup.ts`](../../src/harness/session-setup.ts), read).
2. **Steering.** All three adapters advertise an extension request, `_session/steering`, in their
   `initialize` answer (ran). It puts a message into the turn that is running. In the Claude
   adapter it stops the current generation and the model continues with the new message (read).
   It is an underscore extension: the ACP protocol pages read for this document do not define it.
   What happens when no turn is running differs: the Claude adapter starts a new turn unless the
   caller asks otherwise, and the Codex adapter starts a new turn (read, in the installed code);
   OpenCode refuses and tells the caller to prompt (read, in the source of its development
   branch, not of the installed 2.5.1). This runtime never calls it (read).
3. **A second prompt.** It waits. The driver runs turns of one conversation one after another
   (`runTurn` in [`driver.ts`](../../src/harness/driver.ts), read), and the Claude adapter queues
   prompts too (read). So it is not a way into a running turn.

### An agent that is between turns

The next prompt on its conversation carries the message. If the runtime process was restarted,
the driver loads the session first (`session/load`), or opens a new one and replays the earlier
turns from the `turns` table. This is what a gate answer and a failed check already use.

### What the three adapters do with a client's MCP server

Probe: `initialize`, then one `session/new` that names a stdio stub and an HTTP stub on loopback
with an `Authorization` header, and no prompt, so no model was called. Each adapter started the
stdio stub, sent `initialize` and `tools/list` to both, and sent the header (ran).

| Adapter and version | Transports | Scope of the server | Limit on one tool call | Notes |
| --- | --- | --- | --- | --- |
| Claude adapter 0.66.0 | stdio and HTTP (ran). SSE is advertised (ran, `initialize` only). | The session: the adapter passes the servers into that session's options (read). | About 28 hours for the whole call; 30 minutes without progress on stdio, 5 minutes on HTTP; 60 seconds for an HTTP server to start answering (read, in Claude Code's documentation; that it applies through the adapter is inferred). | Tools are named `mcp__<server>__<tool>`. In `default` mode the agent asks permission for them, and the default policy allows such names ([`harness.md`](../harness.md), read). |
| Codex adapter 1.1.7 | stdio and HTTP (ran). SSE and MCP over ACP are refused (read). | The session's Codex configuration (read). | 60 seconds by default (read, in Codex's documentation; that it applies through the adapter is inferred). The adapter writes only the command, arguments and environment, or the URL and headers, so no other limit can be passed (read). | A client server whose name is already in the user's Codex configuration is dropped without an error, unless an environment variable turns that filter off (read). Codex sent no permission request in any run of this repository ([`harness.md`](../harness.md)), so the policy does not see its tool calls. |
| OpenCode 2.5.1 | stdio and HTTP (ran). SSE is not advertised (ran, `initialize` only). | **The directory, for the life of the process.** Other sessions in that directory can use the server, and a server of the same name replaces the earlier one (read, in OpenCode's documentation and source on its development branch, 2.6). | Not found. | It sent no permission request in this repository's runs either. |

What this does not show: that the model sees the tools and calls them. Reading settles that the
adapters hand the servers to the agent programs; it does not settle the model's side. The
smallest experiment: one turn per adapter on its cheapest model, with the stub's `ping` tool and
the prompt "call the ping tool, then say done". The stub records `tools/call`. Three turns, a few
cents. It was not run.

Two consequences for any design that uses tools:

- **OpenCode.** One agent process serves every session of the same adapter, workspace and model
  environment (`processFor` in [`driver.ts`](../../src/harness/driver.ts), read). Two workers on
  OpenCode in one task therefore share one process and one directory, and so one set of MCP
  servers (inferred). A server that knows its caller by the session it was given to does not work
  there. A likely fix is one OpenCode process per conversation when the runtime supplies a
  server, by adding the conversation key to the process key (inferred, not tried: if OpenCode
  keeps these servers in a background service that several of its processes share, two processes
  in one directory would still share them).
- **Codex.** The server needs a name the user's configuration cannot hold, and the runtime should
  fail the turn when the agent never connected, because the adapter gives no error.

### What "ask and wait" would mean

Take it as the assumption states it: the sender's tool call stays open while the runtime runs a
turn on the recipient's conversation.

- **The step machine.** A step does at most one thing that takes time, then commits its events
  and position in one transaction ([`execution.md`](../execution.md)). A turn inside a turn is a
  second thing inside the same step. Its events would have to be written before the step ends, as
  `turn.started` is today. That is one more exception to "one transaction per step".
- **Resume after a crash.** A turn in flight is asked again; nothing of it was written. The
  recipient's turn may have finished and been paid for. If its events were written early, the log
  holds an answer to a question whose turn never completed. If they were not, the recipient's
  session remembers a question the log does not hold. Asked again, the sender asks again, and the
  recipient sees the question twice.
- **The stall limit.** While the call is open the sender produces no output. A stall limit on a
  turn (the `x-ofs.turn` change now in progress) must count an open tool call as activity, or the
  runtime's own wait cuts the sender. The agents' own limits apply as well: 60 seconds on Codex.
- **One worktree.** The sender is in the middle of its work, perhaps with files half written. The
  recipient's turn runs in the same folder. The policy cannot make that turn read-only: it is one
  policy for the whole driver, and Codex and OpenCode do not ask (roadmap item E9).
- **Deadlock.** The driver queues turns per conversation. If the recipient asks the sender back,
  that turn waits for the sender's own open turn, forever. A rule is needed: a turn that answers
  cannot ask.
- **A person.** If the recipient passes the question to a person, the call would stay open for
  hours. It cannot. The turn must end.

A question that ends the turn has none of these problems. That is the mechanism of design A.

## What Warp documents

From the public pages listed under Sources (read).

- **The model.** One parent agent and its children, one level deep. Each has its own run,
  conversation and usage. A child does not start children of its own.
- **The inbox.** The pages describe a "durable, server-backed message bus". Every agent in an
  orchestration has an inbox addressed by its agent id, and the id is the only address, across
  agent programs and across local and cloud runs.
- **What messages are for.** Short coordination signals: hand-offs, decisions, questions when an
  agent is blocked, status, final results. The parent's prompt and the child's final output carry
  the work itself.
- **Lifecycle events.** Each run reports its state changes on the same bus: in progress,
  succeeded, failed, blocked (waiting on a user action), error, cancelled. The parent sees them
  without asking.
- **Waking.** A child whose run has ended stays addressable by its id and handles a follow-up
  when the parent sends one.
- **In a factory.** The foreman gathers a stage's inputs, hands stages to their workers, reads
  the outputs and takes the matching transition. It passes a worker's questions to the person and
  the answers back, and follow-ups continue the worker's conversation. A leaf stage's worker
  checks its own gates and relays the question through the foreman. The person answers in the
  original conversation with the foreman. A review's verdict is advisory.
- **Cancelling** the parent does not cancel the children.
- **From outside.** A coding agent sends work to a factory and follows it through an MCP server
  with tools to send a run, read a run and read the foreman's conversation. That server does not
  push the foreman's messages to the caller; the caller reads again.

What the pages do not say:

- The shape of a message, its size limit, or the name of a tool or endpoint that sends one.
- Whether delivery is ordered, whether it can repeat, and how long a message is kept.
- Whether a message interrupts a running agent or waits for its next step.
- How a finished agent is woken: a new run, or the same one continued.
- Who may message whom, beyond parent and children. One pattern has peers find each other
  through messaging; no rule is given.
- Any cap on a back-and-forth, beyond a "budget" named in the critic pattern.
- Whether factory workers use this bus at all. The orchestration page says that factory dispatch
  has its own configuration and that not everything on the page applies to it. That the foreman's
  relay runs on the bus is inferred.
- Whether the person's answer reaches the worker in the person's words or in the foreman's.

## Three designs

From smallest to largest. The YAML in each was validated against the vendored factory schema
(ran); that schema accepts any value under an `x-` key. Each new field also needs an entry in
[`schemas/x-ofs.schema.json`](../../schemas/x-ofs.schema.json), which rejects unknown keys.

### A. Questions

A worker asks the worker that drives its scope. That worker answers, or passes the question to a
person through a gate. Nothing else is added: no notes, no tools, no listener.

**What the factory author writes.**

```yaml
stages:
  implement:
    worker: implementer
    prompt: Make the change the request describes.
    outputs: A one-paragraph summary of the change.
    x-ofs:
      ask:
        max: 2            # questions per visit; default 2
        gate: clarify     # optional: the gate a question may go to a person through
    gates:
      clarify:
        when: The foreman passed a question of the worker on to a person.
        prompt: Answer the worker's question.
        outputs: The answer, in your own words.
    to: end
```

`x-ofs.ask` is `true` or `{ max?, gate? }`. Without it a stage cannot ask. Without `gate` a
question never reaches a person. The gate is an ordinary OFS gate, so another tool reads a valid
factory. Three rules set it apart from the stage's other gates:

- The runtime opens it only for a passed question. It is skipped when the stage completes.
- The worker cannot ask for it with `needs_gate`. Today a stage may request any gate it declares
  (`stepTurn`, and the `requestable` list in its prompt); the ask gate is taken out of that list
  and a direct request is rejected, or the foreman would be bypassed.
- It opens at most once per visit, as every gate does today (`requested` in the position). After
  one pass in a visit the foreman is no longer offered the pass and must answer. So `max: 2`
  means at most two questions, of which at most one goes to a person.

**The protocol.** The stage's turn may end with:

````text
```ofs-result
{ "status": "needs_answer", "question": "..." }
```
````

The runtime then asks the scope's worker, in that worker's own conversation, with the question,
the stage and the asking worker. That turn ends with `{ "answer": "..." }`, or with
`{ "pass": true, "reason": "..." }` when the stage names a gate. There are no tools.

**Events.**

| Type | Payload | When |
| --- | --- | --- |
| `question.asked` | `id`, `visit`, `attempt`, `from`, `to`, `question` (a text reference) | A stage turn ended with a valid question. |
| `question.answered` | `id`, `by` (worker), `answer` (a text reference) | The scope's worker answered. |
| `question.passed` | `id`, `gate`, `gateId`, `reason` | The scope's worker passed it on; `gate.opened` follows in the same step, in mode `requested`. |

A turn that answers is a `turn.completed` with `kind: answer`. A refused question is an
`output.rejected` with the reason. After a passed question the existing events follow:
`gate.answered`, `gate.resumed`.

**Changes.**

| File | Symbol | Change |
| --- | --- | --- |
| `schemas/x-ofs.schema.json` | `$defs.stage` | Add `ask`. |
| `src/load/xofs.ts` | `checkStageXOfs` | The shape; `gate` names a gate of the stage. |
| `src/review/validate.ts` | `checkReviewRules` | `ask` on a review stage is an error. |
| `src/load/codes.ts`, `docs/validation.md` | | The new codes. `ask` on a stage whose worker drives its own scope is an error: it would ask itself. |
| `src/exec/config.ts` | `stageSettings`, `StageSettings` | Read `ask`. |
| `src/exec/protocol.ts` | `parseStageReply`, new `parseAnswerReply` | The two result shapes. |
| `src/exec/prompts.ts` | `stageProtocol`, new `answerPrompt` and `afterAnswerPrompt` | Tell the stage it may ask; ask the scope's worker; continue the stage with the answer. |
| `src/exec/position.ts` | `Phase` | A phase `answer` with the question's id and text reference. |
| `src/exec/events/turn.ts` | `TurnPayloadMap` | The three events. |
| `src/exec/executor.ts` | `stepTurn`, `step`, new `stepAnswer`, `normalizeGates` | Commit the question; run the answer turn; on an answer go back to phase `turn` with the follow-up and the same attempt; on a pass go to phase `wait`; skip the ask gate at completion; leave the ask gate out of `requestable` and reject a `needs_gate` that names it. |
| `src/model/types.ts` | `TurnKind` | Add `answer`. |
| `src/exec/rebuild.ts`, `src/exec/log.ts` | `rebuildTaskState`, `renderLogText`, `renderTrace` | The new phase and events. |
| `src/exec/fake-agent.ts` | `reply`, `scriptTable` | `reply.needsAnswer`, `reply.answer`, `reply.pass`; match on kind `answer`. |
| `src/ui/server/api/task.ts` | `taskDetailView` | Questions in the task's data. |

The harness does not change.

**What the control room shows.** On the task's timeline: who asked whom, the question, the answer
and who gave it, or that it was passed on and through which gate. A question that was passed on is
an ordinary open gate in the inbox, with the worker's question as its question. The cost of
answer turns is counted on the task, as edge turns are (decision 196). The server part is small;
the rows belong to the rebuilt page.

**Tests**, all with the fake agent:

- A question, an answer, and the stage continues in the same conversation with the same attempt.
- A pass opens the named gate with the worker's question; the stage continues with the words of
  `gate.answered`, not with text from the foreman.
- A `needs_gate` that names the ask gate is rejected. After one pass in a visit the answer prompt
  offers no pass, and a second pass is refused.
- A question on a stage without `x-ofs.ask` is rejected and uses an attempt. The third question
  with `max: 2` is rejected; the task fails at `maxAttempts` with the reason.
- An answer turn that returns a question, or no valid result, is asked again and fails at the
  bound.
- A crash after `question.asked`, and a crash during the answer turn: the resumed run gives the
  same trace.
- `rebuildTaskState` equals the cached state in phase `answer`.
- A review stage with `ask` and a self-asking stage are validation errors.
- The review prompt of a task that held questions is byte for byte the prompt of the same task
  without them.

**Size.** Medium: one phase, one turn kind, three events, three prompts, about the size of the
path a requested gate takes today.

**Depends on.**

- E5, so that a passed question continues only on a `gate.answered` in the log (pulled into
  0.2.4).
- 0.2.2 and 0.2.3 change the same files of `src/exec`; A should not be built at the same time.
- 0.2.8 lets one approval answer gates marked pre-approvable. An ask gate must never be one: its
  question does not exist when the approval is given. A validation rule says so.
- 0.2.9 lets a person answer on the page. A passed question is an ordinary open gate, so it can
  be answered there with no further work.
- U1 stays open. A passed question waits on the same channel as every gate, a terminal on the
  machine. In the dogfood record that channel was the bottleneck: the owner was away and no gate
  was answered by a person. A does not change that; it only lets the foreman settle the
  questions that need no person.
- A turn limit per stage (C2) applies to an answer turn as the asking stage's limit.

**Goals.**

| Goal | Result | Why |
| --- | --- | --- |
| 1 | Not met for parallel work; delegate and verify unchanged | It adds no way to run two things at once. |
| 2 | Met | It is in the turn protocol, so it is the same on every adapter. One machine, one task. |
| 3 | Met | The runtime resumes the asking worker when the answer exists. Nobody polls. |
| 4 | Met inside a task | The question and the answer land in two existing conversations. A completed task still takes no follow-up. |
| 5 | Met for questions | A question and its answer are events with a sender and a recipient. |
| 6 | Met | The foreman answers or passes on; the person's words come from the gate; revisions already continue the conversation. |

### B. A mailbox between declared workers

A adds one fixed route. B lets the factory declare routes, adds notes that need no reply, and
gives agents tools so that a note can be sent without ending the turn. Delivery is queued: a
message waits for the recipient's next turn.

**What the factory author writes.**

```yaml
x-ofs:
  messaging:
    allow:
      - { from: implementer, to: [foreman, planner] }
      - { from: planner, to: [implementer] }
    maxPerTask: 30
    maxBytes: 4000
blueprint:
  stages:
    implement:
      worker: implementer
      prompt: Make the change the plan describes.
      outputs: A one-paragraph summary of the change.
      x-ofs:
        ask:
          to: planner     # a question for a declared worker, not only the scope's
          max: 2
      to: end
```

Nothing is allowed unless a rule allows it. A rule that names a worker staffing a review stage,
as sender or as recipient, is a validation error.

**Tools.** One MCP server, named so that it cannot collide with a server in the user's own
configuration, in each session of a worker that a rule names.

| Tool | Arguments | Returns |
| --- | --- | --- |
| `send_message` | `to` (worker), `text`, `replyTo?` (message id) | `{ id, status: "queued" }`, or an error: not allowed, over the limit, too long. |
| `list_messages` | `unreadOnly?` | The messages addressed to the caller in this task: `id`, `from`, `text`, `sentAt`, `replyTo?`. |

If the server's name starts with `ofs`, no tool name may contain `answer`: the default policy
denies a tool whose full name matches `ofs[\w-]*answer`
([`permissions.ts`](../../src/harness/permissions.ts), read), and a deny rule wins over the rule
that allows `mcp__` tools. A question still ends the turn, as in A.

**Where the server runs.** In the runtime process, over HTTP on loopback, on a port the system
picks, with a token per session in a header. All three adapters accept an HTTP server and send
the header (ran). A stdio server would be a child of the agent and would need its own way back to
the runtime. The server accepts a call only while that session's turn is in flight. Sent messages
are held with the turn and committed with its step, so "one transaction per step" stays whole. If
the process dies, they are gone with the turn, and the turn is asked again.

**Delivery.** The recipient's next prompt gets a section with its unread messages, whatever the
turn's kind, except review turns and judge turns. Delivery can repeat after a crash; a message
has an id.

**Events.**

| Type | Payload | When |
| --- | --- | --- |
| `message.sent` | `id`, `from`, `to`, `text` (a text reference), `replyTo?`, `via` (`tool` or `result`) | With the step of the turn that sent it. |
| `message.refused` | `from`, `to`, `reason` (`not-allowed`, `limit`, `too-long`, `review-stage`) | With the same step. |
| `message.delivered` | `ids`, `to`, `how` (`prompt` or `tool`) | With the step of the turn that received them. |

**Changes**, on top of A.

| File | Symbol | Change |
| --- | --- | --- |
| `schemas/x-ofs.schema.json` | `$defs.factory`, `$defs.stage` | `messaging`; `ask.to`. |
| `src/load/xofs.ts`, `src/review/validate.ts` | `checkFactoryXOfs`, `checkReviewRules` | The rules name workers that exist; none staffs a review stage. |
| `src/harness/` | new `session-tools.ts` | The loopback server: tokens, the host check, the turn in flight. It imports nothing of the human channel. |
| `src/harness/driver.ts` | `openSession`, `turn`, `processFor` | Add the server to `session/new` and `session/load`; open and close the turn's window; fail the turn when the agent never connected; one process per conversation for an adapter whose servers are per directory. |
| `src/harness/adapters.ts` | `AdapterCapabilities` | Say whether an adapter's MCP servers belong to the session or to the directory. |
| `src/model/types.ts` | `TurnRequest`, `TurnResult` | The tools a turn offers; the messages it sent. |
| `src/exec/executor.ts` | `turn`, `stepTurn`, `stepEdges`, `stepGates` | Offer no tools on a review turn; turn sent messages into events; add the delivery section. |
| `src/exec/prompts.ts` | new `messagesSection` | The delivery section. |
| `src/exec/store.ts` | | A cache table of messages and their delivery, written from the events. |
| `src/ui/server/api/task.ts`, `src/ui/server/factory-map.ts` | | Messages in the task's data; the declared routes on the map. |

**What the control room shows.** A thread per task: sender, recipient, text, when it was
delivered and into which turn, and every refusal with its reason. On the factory map, the
declared routes, drawn apart from the edges, because a message is not a transition.

**Tests.** The mock agent of the harness tests calls the tools over HTTP. A token is refused
outside its turn. A route not declared is refused and logged. The cap holds. A review turn's
`session/new` carries only the worker's own servers, and its prompt has no delivery section. A
crash during a turn that sent a message leaves no message. The server module imports none of
`human.ts`, `gates.ts` and `interventions.ts`. No tool name matches the deny rule. A real test
with one small turn per adapter shows the model calling `send_message`.

**Size.** Large: a listener in the harness, tokens, three adapters that differ, delivery, rules,
a view.

**Depends on.** A. The rebuilt page. The experiment that shows a model calling a client's tool,
on each adapter. Closing E4 for `$OFS_HOME` does not protect the session tokens: they live in the
agents' processes, not in a file (see the loopback answer below).

**Goals.**

| Goal | Result | Why |
| --- | --- | --- |
| 1 | Not met for parallel work; delegate slightly wider | A worker can ask a specialist that is not its scope's worker. |
| 2 | Partly | The same tools on all three adapters, but OpenCode shares a client's servers across the sessions of a directory, and no model was shown to call them. Messages stay inside one task. |
| 3 | Met | Delivery is the runtime's act at the next turn. `list_messages` exists for reading during a turn, not for waiting. |
| 4 | Met inside a task | As in A. |
| 5 | Met | Notes are addressed and logged. |
| 6 | Met | As in A. |

### C. Waiting calls and parallel workers inside one task

C adds what the other two leave out: several workers of one task running at the same time, and a
question that a running worker gets answered without ending its turn.

**What the factory author writes.**

```yaml
stages:
  split:
    worker: foreman
    prompt: Split the request into independent parts, one per package.
    outputs: The parts, each with the files it owns.
    to: build
  build:
    worker: implementer
    prompt: Make the change for your part only.
    outputs: A one-paragraph summary of the change for this part.
    x-ofs:
      parallel:
        over: split.parts   # one run of this stage per item
        max: 3
      ask:
        wait: true          # the question is a tool call that stays open
    to: end
```

**Tools.** Those of B, and `ask_worker` with `to`, `question` and `timeoutSeconds?`. It returns
`{ reply }`, or an error when the recipient is busy, itself waiting, or the time is up.

**What it needs.**

- A worktree per parallel run, and a step that joins their branches. Tasks that touch the same
  files already conflict at merge, and the roadmap says that needs a design (item D1).
- A position that is a set of runs, not a stack: `Position` in
  [`position.ts`](../../src/exec/position.ts) and every `step*` function of the executor. Leases,
  attempts and visit counters per run.
- Events written before their step ends for every waiting question and its answer, and a rule for
  the answer that exists in the log when the asking turn is issued again.
- A session with an open question cannot be asked. A turn that answers cannot ask.
- A tool call that outlives Codex's 60 seconds. With the adapter as it is, it cannot (read).
- For news that should reach a running worker, steering, which is an extension outside the
  protocol pages and behaves differently per adapter when the session is idle.
- A way to keep one conversation's server apart from another's on OpenCode, as in B, and a
  per-turn policy for the answering turn.

**Events.** Those of A and B, and `parallel.started`, `parallel.run.ended`, `parallel.joined` and
`message.steered`.

**Changes**, on top of B. The table names where the work falls; C is not designed to the level
of A, because the recommendation is not to build it.

| File | Symbol | Change |
| --- | --- | --- |
| `schemas/x-ofs.schema.json` | `$defs.stage` | `parallel`; `ask.wait`. |
| `src/exec/position.ts` | `Position`, `Frame`, `Phase` | Several runs in flight, each with its own phase. |
| `src/exec/executor.ts` | `run`, `step`, `commit`, every `step*` | Take a step per run; join; write a waiting question and its answer before the step ends. |
| `src/exec/store.ts`, `src/exec/rebuild.ts` | leases, `rebuildTaskState` | A lease and counters per run; rebuild a set of runs. |
| `src/registry/worktrees.ts` | the worktree provider's `prepare` and `commit` | A worktree and a branch per parallel run; the join. |
| `src/harness/driver.ts` | `turn`, `answerPermission` | Keep a tool call open across another conversation's turn; a policy per turn. |
| `src/harness/acp-client.ts` | new request | Call `_session/steering`. |
| `src/harness/session-tools.ts` | | `ask_worker`, and the rules against deadlock. |

**What the control room shows.** A task with several stages running, one lane per run, the open
questions between lanes, and the join.

**Tests.** Everything above under a crash at each point, plus the deadlock rules, plus real runs
on each adapter for the waiting call.

**Size.** Very large. It changes what a task's position is.

**Depends on.** The owner reversing "more than one stage at a time per task" under "Not planned";
a design for D1; B.

**Goals.**

| Goal | Result | Why |
| --- | --- | --- |
| 1 | Met | It is the only design with parallel work inside a task. |
| 2 | Partly | The waiting call does not work on Codex as its adapter stands. |
| 3 | Met | The executor joins the runs when they end; steering reaches a running worker. |
| 4 | Met inside a task | As in A. |
| 5 | Met | As in B. |
| 6 | Met | As in A. |

If parallel work is wanted, a smaller route exists and should be weighed first: a stage that
starts several **tasks** and waits for them. Tasks already run in parallel, each with its own
worktree, log and run slot, and the wait can use the timer that 0.2.3 adds. That is close to
Warp's own model, where each child is a run of its own. It is not designed here.

## What it must not break

Answered for A, with what changes in B and C.

**Reviewer independence.** A: `ask` on a review stage is a validation error, and the recipient is
always the scope's worker, so nothing is delivered into a review turn. `reviewPrompt` is not
touched; a test holds it byte for byte. The question and the answer sit in the author's and the
foreman's conversations, which the reviewer never sees. One thing is new: the foreman's answer can
steer the author, and the reviewer does not know it; the answer is in the log. B: a rule that
names a reviewing worker is an error, a review turn is offered no tools, and on OpenCode the
reviewer must not share the author's set of servers, or it sees the author's server (inferred
from OpenCode's directory scope; whether a process of its own is enough was not tried).

**The human-only gate channel.** Could a message answer a gate? In A there is no code path.

- A question, an answer and a pass are their own event types. Only `gate.answered` continues a
  task that waits at a gate, and only `answerGate` writes it.
- The foreman's pass opens a gate. It does not answer one. The worker then gets the person's
  words from the gate record, placed there by the runtime.
- A has no tool and no listener, so no new surface exists for an agent to call.

What stays as it is: an agent can still type `ofs answer` in a shell, and the guard against that
matches plain spellings only (E4); a task still leaves a gate on a table row (E5). A does not
widen either, but its pass rests on gates, so E5 should be closed first. In a process of the same
user "impossible" is not on offer, as the roadmap says; what A gives is that the feature adds no
route. B adds a listener: its module must not import `human.ts`, `gates.ts` or
`interventions.ts`, with a test like the one the MCP server has, and its tools cannot write an
event whose type starts with `gate.` or `task.`.

**The complete log and resume.** A: every question, answer and pass is a step of its own, with
its events and its checkpoint in one transaction. A turn in flight at a crash is asked again, as
today. The `turns` table holds both conversations, so a driver that cannot load a session replays
them. B keeps this by holding sent messages until the step commits. C does not: it needs events
before their step ends.

**The permission policy.** A changes nothing: an answer turn is a turn like an edge turn, under
the same policy. B adds tools that the policy allows by name for Claude and never sees for Codex
and OpenCode (E9), so the server itself enforces the rules, not the policy.

**One writer in a worktree.** A: one turn at a time. The answer turn runs in the task's folder
while the asking worker is between turns, exactly as edge and gate turns do today. It could edit
files there; decision 5 below asks whether the runtime should detect that. B: the same. C: two
writers unless every parallel run has its own worktree.

**Loops between two agents.** A: only a stage turn can ask; a turn that answers cannot. So the
depth is one, by the shape of the protocol. `x-ofs.ask.max` bounds questions per visit, and
`maxVisits` bounds visits. At the cap the question is rejected like any bad result and uses an
attempt; at `maxAttempts` the task fails and says why. B: `maxPerTask` on top, and a refusal is an
event. C: the same caps, plus the two rules against deadlock.

**A loopback endpoint that any process of the user can reach.** A has none. B has one. It binds
to `127.0.0.1` only, checks `Host` as the control room does
([`http.ts`](../../src/ui/server/http.ts)), takes JSON posts only, and wants a token per session.
The token is in the agent's own process and, depending on the agent, perhaps in its arguments, so
another process of the same user could find it. It is a guard against mistakes, not a boundary.
What bounds the damage is what the tools can do: send a message along a declared route in one
task while that session's turn runs, and read that session's own messages. They cannot start a
task, answer a gate or read another task.

## What each design gains over the blueprint, and what it costs

| Design | Gain over outputs, follow-up prompts and the fresh reviewer | Cost in control | Cost in debugging |
| --- | --- | --- | --- |
| A | A worker that is unsure can ask instead of guessing or failing, on stages with no gate. The foreman filters what reaches the person. | An agent now instructs another agent mid-stage. It is bounded, logged, and off unless the stage says `ask`. | Small. Still one turn at a time; a question is two more rows in the timeline. |
| B | A note for one worker instead of an output every later stage reads; a question to a specialist. | Flows that the blueprint's graph does not show. A listener and tokens. Rules to keep right. | Medium. Why a worker did something may now sit in a message from two stages ago. Three adapters behave differently. |
| C | Parallel work inside a task. | The step model, one writer, and resume all change. | Large. Several turns at once, and events written before their step. |

The gain of B over A is thin. A note that travels forward is what `outputs` already is, and a
note that travels back is what a follow-up prompt already is. What is left is the address and the
specialist, and no friction in the dogfood record asks for either. The gain of C is real but it is
a different feature, parallel work, with messaging as a small part of it.

The frictions the record does list are not closed by any of the three. Review rounds are
expensive (C4), and a dialogue between author and reviewer is exactly what the review policy
rules out. Tasks that touch the same files conflict at merge (D1); that needs its own design
before C. A finished task that nobody sees (U3) needs a notification to the person.

So: A is enough to meet the factory goal, and B and C are not worth building yet. Whether A
itself is worth building now is open, because the record shows no task that needed it.

## Recommendation and decisions

Build A, as the first slice after 0.3. The owner has put the patches of
[issue 1](https://github.com/gigabrain-os/ofs-runtime/issues/1) first, and the roadmap's 0.3 holds what
remains of what was built; a new feature belongs in neither. If the owner wants it sooner, the
earliest safe point is after 0.2.4, which closes E5.

Decisions before any code:

1. **Build it now, later or not at all?** Options: nothing until a real task shows the need; A
   alone; A and B together. Pick: A alone, at the point decision 8 names. If the owner prefers
   evidence first, count in the next real tasks how often a stage states an assumption it could
   not check.
2. **How does a worker ask?** Options: a result that ends the turn (`needs_answer`); a tool whose
   call stays open. Pick: the result. It is the same on every adapter, it survives a crash, and a
   question for a person has to end the turn anyway.
3. **Who can be asked in A?** Options: the scope's worker only; any worker the factory names.
   Pick: the scope's worker only. Naming others is B.
4. **How does a question reach a person?** Options: only through a gate the stage declares and
   `x-ofs.ask.gate` names; a gate the runtime makes up. Pick: a declared gate only, so the person
   is asked only where the factory says so and the factory stays plain OFS.
5. **May the answering worker change files?** Options: as today for edge turns, nothing checked;
   the runtime compares the worktree before and after an answer turn and rejects the turn on a
   change. Pick: compare and reject. The turn is new, so the stricter rule costs nothing yet.
6. **Does a reviewer ever take part?** Options: never; a reviewer may ask the foreman. Pick:
   never. The foreman's conversation holds the author's questions, and its answer could carry
   them to the reviewer.
7. **The limits.** Options for `max`: 1, 2, 3 per visit. Pick: 2, and 4000 bytes per question.
8. **The version.** Options: a patch of 0.2.x after 0.2.4; a slice of 0.3; the first slice after
   0.3. Pick: the first slice after 0.3.

## Why not A2A

A2A (Agent2Agent, version 1.0.0) is a protocol for one program, the client, handing a task to an
agent service that another party runs. The service publishes an Agent Card, takes a message over
HTTP and returns a task that moves through states; the client polls, streams or registers a
webhook (read).

That shape does not match an inbox inside one orchestrator:

- A message has two roles, user and agent, and no sender or recipient among peers (read). An
  inbox per worker would be this runtime's own invention on top.
- The specification says messages are not a reliable way to deliver critical information (read).
  The log has to be the store either way.
- Every agent would be a server with an endpoint and authentication on every request. The workers
  here are child processes that already talk to exactly one party, the runtime.
- It would add a listener and a dependency to solve a problem that one process does not have.

Where it could still fit later is the edge of a factory: an outside agent that sends work in and
follows it, or a remote agent that does a stage. The first is what `ofs mcp` already does for an
MCP client, and Warp's own interface for outside coding agents is an MCP server too (read). The
second is a remote runner, which the roadmap does not plan. If the edge is ever built, a task
waiting at a gate must map to the state for authorisation obtained out of band, never to the
state that invites the client to send the missing input.

Other protocols met on the way:

- **MCP** connects an agent to tools. It is not a protocol between agents, but it is the right
  agent-facing side for design B, and ACP lets a client name its own MCP server (read).
- **MCP over ACP** is a draft that would carry those tool calls over the ACP connection itself,
  with no second process or port (read). None of the three adapters supports it today: Codex
  reports it off (ran), OpenCode's documentation says so (read), the Claude adapter does not
  report it (ran).
- **The Agent Communication Protocol** (the other ACP) describes itself as now part of A2A (read,
  in its repository). It is not a separate choice.
- **ANP** is a protocol suite for identity, discovery and secure messaging between agents across
  the open internet (read, in its repository). It is about strangers on a network.
- **SLIM**, from AGNTCY, is a transport layer with routing nodes and encryption under protocols
  such as A2A and MCP (read, in its repository). It is infrastructure for distributed agents.

No existing standard is needed for the in-runtime case. The closest fit is the pair this runtime
already uses, ACP with an MCP server named by the client, and design B is exactly that.

## Sources

Read on 2026-12-18.

- This repository: [`architecture.md`](../architecture.md), [`execution.md`](../execution.md),
  [`harness.md`](../harness.md), [`events.md`](../events.md), [`review.md`](../review.md),
  [`mcp.md`](../mcp.md), [`roadmap.md`](../roadmap.md), [`dogfood.md`](../dogfood.md);
  [`src/exec/executor.ts`](../../src/exec/executor.ts), [`position.ts`](../../src/exec/position.ts),
  [`prompts.ts`](../../src/exec/prompts.ts); [`src/harness/driver.ts`](../../src/harness/driver.ts),
  [`session-setup.ts`](../../src/harness/session-setup.ts), [`adapters.ts`](../../src/harness/adapters.ts),
  [`capabilities.ts`](../../src/harness/capabilities.ts), [`permissions.ts`](../../src/harness/permissions.ts);
  [`src/runtime/human.ts`](../../src/runtime/human.ts); the schemas under
  [`schemas/`](../../schemas).
- Warp: [orchestration](https://docs.warp.dev/platform/orchestration/),
  [running orchestrated agents](https://docs.warp.dev/platform/orchestration/multi-agent-runs/),
  [how factories work](https://docs.warp.dev/factories/how-factories-work/),
  [factory workers](https://docs.warp.dev/factories/factory-agents/),
  [gates](https://docs.warp.dev/factories/blueprints/gates/),
  [Factory MCP](https://docs.warp.dev/factories/factory-mcp/).
- ACP: [session setup](https://agentclientprotocol.com/protocol/session-setup),
  [prompt turn](https://agentclientprotocol.com/protocol/prompt-turn),
  [extensibility](https://agentclientprotocol.com/protocol/extensibility),
  [MCP over ACP (draft)](https://agentclientprotocol.com/rfds/mcp-over-acp).
- The adapters, as installed: `@agentclientprotocol/claude-agent-acp` 0.66.0 and
  `@agentclientprotocol/codex-acp` 1.1.7 (their built code); OpenCode 2.5.1 (the program), and
  its [ACP documentation and source](https://github.com/anomalyco/opencode) on the development branch.
- [Codex, MCP configuration](https://developers.openai.com/codex/mcp);
  [Claude Code, MCP](https://code.claude.com/docs/en/mcp).
- [A2A specification 1.0.0](https://a2a-protocol.org/v1.0.0/specification/) and its
  [repository](https://github.com/a2aproject/A2A).
- [Agent Communication Protocol](https://github.com/i-am-bee/acp),
  [ANP](https://github.com/agent-network-protocol/AgentNetworkProtocol),
  [SLIM](https://github.com/agntcy/slim), [MCP](https://modelcontextprotocol.io).

## Not verified

- That a model sees and calls a tool of a client's MCP server, on any of the three adapters. The
  probe shows the connection and the tool list only. No model was called for this document.
- Steering in use. Only its advertisement was run; its behaviour was read in the adapters' code.
- OpenCode's directory scope for MCP servers on the installed version. It was read in the
  documentation and source of a later version, and not tried with two sessions. Whether one
  process per conversation separates the servers was not tried either.
- That Claude Code's time limits on MCP tool calls apply unchanged through the ACP adapter.
- Whether an agent keeps a session's MCP token where another process can read it.
- Any limit OpenCode puts on the length of one tool call.
- Loading a session on Codex and OpenCode, which follow-ups after a restart depend on. The
  repository's own documents list it as not run.
- That the Codex adapter drops a client server on a name collision: read in its code, not tried.
- A finding outside this proposal: OpenCode 2.5.1 reports no SSE support for MCP (ran), and the
  `opencode` preset declares it ([`adapters.ts`](../../src/harness/adapters.ts), read).
  `checkInitializeCapabilities` treats that as a mismatch and fails the session (read). It was
  not run through the driver, and a machine config can override the preset.
- Warp's product itself. Everything about it is from its public documentation.
- `npm run format:check` was not run: the worktree has no `node_modules`. The formatter's
  configuration does not list Markdown files (read).
