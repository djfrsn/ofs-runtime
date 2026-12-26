# Harness

The harness layer (`src/harness`) runs agent turns for the executor. Every agent is
reached over [ACP](https://agentclientprotocol.com) (Agent Client Protocol) on stdio,
through `@agentclientprotocol/sdk` (pinned 1.3.0). The layer implements the
`AgentDriver` contract from [`src/model/types.ts`](../src/model/types.ts).

| Module | What it does |
| --- | --- |
| `adapters.ts` | Adapter config (plain data), the built-in presets, merging the machine config's `adapters`. |
| `antigravity.ts` | The preset of [Antigravity](#antigravity). |
| `agent-ways.ts` | Where one agent goes its own way in the protocol, as its preset says it. |
| `repository-guard.ts` | Keeps an agent from running beside files of the repository that let it act without asking. |
| `env.ts` | The environment of an agent child process, and which agent this machine is set up for. |
| `acp-client.ts` | One agent process: spawn, `initialize`, `session/new`, `session/load`, config options, `session/prompt`, cancel, timeouts, shutdown. |
| `turn.ts` | Collects a turn from `session/update` notifications: text, tool calls and their times, cost. |
| `tool-call.ts` | What a tool call says of itself: its command, the tool's name, the paths it names. |
| `conversation.ts` | Collects what came back in a turn: each call's input and result, the thinking and the to-do list ([below](#what-came-back)). |
| `result-content.ts` | What an agent's report of a finished call says came back, and of what kind it is. |
| `live-tail.ts` | What a command that still runs wrote last ([below](#while-a-turn-runs)). |
| `thoughts.ts` | The thoughts of a turn, for its record and for a reader while it runs ([below](#while-a-turn-runs)). |
| `cut-text.ts` | Cuts a large text, and keeps its errors. |
| `secret-text.ts` | Takes secrets out of a text, and says which files are secret. |
| `secret-values.ts` | Takes out the values that stand behind a name such as `password`. |
| `secret-command.ts` | Says whether a command line prints a secret file. |
| `refusals.ts` | Asks an agent that ended its turn on a refusal to go on, in the same turn. |
| `turn-watch.ts` | The stall clock of a running turn and the optional hard limit on its wall time. |
| `prices.ts` | What a model's tokens cost: the built-in table, the machine config's `prices` over it, and how a model id is matched. |
| `turn-usage.ts` | The usage recorded for a turn: the tokens, this turn's share of a cumulative cost, and the estimate when no cost was reported. |
| `session-setup.ts` | `_meta`, MCP servers, mode/model/reasoning selection, the first prompt. |
| `options.ts` | A session's config options as the agent reports them: a select's values, the option a setting goes through, the level read back. |
| `models.ts` | `listAdapterModels`: the models an agent offers here, read from one promptless session (`ofs models`). |
| `driver.ts` | `AcpAgentDriver`: maps `sessionKey` to ACP sessions, answers permission requests. |
| `permissions.ts` | The permission policy: its shape, the default one, and overrides of it. |
| `permissions-decide.ts` | How the policy decides one request. |
| `permissions-turn.ts` | The rules of the kind of the turn, before the policy. |
| `permissions-state.ts` | The default policy's rules about the runtime's state and the commands on a task. |
| `permissions-paths.ts` | The paths a request names, and whether they are inside the workspace. |
| `permissions-text.ts`, `permissions-line.ts` | Which part of a command line is text and not a command; the reader of the line. |
| `permissions-saved.ts` | The folder a session's own harness saves long output in. |
| `permissions-scratch.ts` | The task's scratch folder and the machine's temporary folder: which requests stay in them, and what a refusal says of the first. |
| `permissions-tasks.ts` | Which paths are files of the factory's other tasks, which a stage's turn may read. |
| `permissions-answer.ts` | The answer the agent is given, and what is recorded of it. |
| `capabilities.ts` | `checkCapabilities` (before a run) and the `initialize` check (at session start). |
| `session-table.ts` | `MemorySessionTable`, an in-memory `SessionTable` for tests. |

Each file exports its own names; import from the file that defines what you need.

## Using the driver

```ts
const { adapters, diagnostics } = resolveAdapters(machineConfig.adapters);
const problems = checkCapabilities(effectiveFactory, adapters, { acknowledgeLocalRunner: false });
// refuse to start when `problems` has an error

const { policy } = applyPolicyOverride(defaultPermissionPolicy(), effectiveFactory.ext['x-ofs']?.permissions);
const driver = new AcpAgentDriver({ adapters, sessions: stateStore.sessions, policy, onEvent });
const result = await driver.runTurn(request);
await driver.close();
```

`AcpAgentDriverOptions`: `adapters`, `sessions` (default in memory), `policy` (default
`defaultPermissionPolicy()`), `env` (parent environment, default `process.env`),
`turnLimits` (for turns whose request carries none; default: the stall limit below and no limit
on wall time), `requestTimeoutMs` (setup requests, default 120 s), `cancelGraceMs` (default
10 s), `onEvent`.

## How long a turn may run

**The runtime does not limit how long an agent works.** An implementation turn may run for
hours; as long as the agent keeps sending, its turn keeps running until the agent ends it. What
the runtime watches is an agent that has stopped doing anything.

| Limit | Default | What it does |
| --- | --- | --- |
| `stallSeconds` | 1800 | The turn is cut when the agent sends **nothing** for this long. |
| `maxSeconds` | none | A hard limit on the turn's wall time; it cuts an active turn too. Off unless set. |

**Activity** is anything the agent sends during the turn: a session update of any kind (message
or thought text, a tool call, a tool call update, a plan) and a permission request. Each one
restarts the stall clock. A tool call that is in progress is *not* activity by itself, so a
command that hangs is noticed like any other silence
([`turn-watch.ts`](../src/harness/turn-watch.ts)).

Both limits are set under `x-ofs`, in whole seconds, never under 60:

```yaml
x-ofs:
  defaults:
    turn: { stallSeconds: 1800 }        # every turn of this factory
blueprint:
  stages:
    implement:
      x-ofs:
        turn: { stallSeconds: 3600, maxSeconds: 28800 }   # this stage only
```

A stage's value wins over the factory default, key by key; the factory default wins over the
built-in default. Turns that belong to no stage — an edge choice, a gate decision, a judge — use the factory default. A review stage is a stage like any other.
`ofs validate` rejects a value that is not a whole number of seconds, a limit under 60 s, a
`maxSeconds` below the `stallSeconds` in effect — either of the two may be the stage's own or
the factory's default — and an unknown key under `turn` ([validation.md](validation.md)). A key
inherits by being left out; written with no value after it, it is a mistake, not an "unset".

A cut turn fails with a `timeout` error whose message says which limit cut it, when the last
activity was and what it was, and the setting to raise. The same facts are fields of the
`error` event's payload (`cut`: `limit`, `limitSeconds`, `lastActivityAt`, `lastActivity`;
[events.md](events.md)). What follows a cut is what follows any timeout — `session/cancel`, the
grace period, the kill — and the executor asks the turn again; [execution.md](execution.md) says
what bounds that.

## Adapters

An adapter is data, keyed by `harness.type`:

| Field | Meaning |
| --- | --- |
| `command`, `args` | How to start the agent. `command` is looked up on `PATH` unless absolute. |
| `env` | Extra variables for the agent process. |
| `stripEnv` | Variable names removed from the agent's environment. In the machine config also `true` (the default billing keys and the preset's own) or `false` (strip nothing). |
| `capabilities` | `loadSession`, `mcp: { stdio, http, sse }`, `modelSelection`, `reasoningLevel`, `permissionRequests`. A preset also declares `steering` ([below](#a-message-during-a-turn)), which is no setting. |
| `modelVia`, `reasoningVia` | `{ configOptions: [ids], category?, env? }`: the ACP config option ids (then category) to set, or an environment variable for the process. |
| `systemPrompt` | `meta`: the worker prompt goes in `_meta.systemPrompt.append` on `session/new` and `session/load` (`antigravity`: in `_meta.antigravity.systemPrompt.append`). `prompt`: it is prepended to the first prompt of a new session. |
| `sessionMeta` | Merged into `_meta` of `session/new` and `session/load`. |
| `mode` | Session mode selected after a session opens (fails the turn if the agent does not offer it). |

Presets:

| Type | Command | Strips | Notes |
| --- | --- | --- | --- |
| `claude-code` | this Node binary + `@agentclientprotocol/claude-agent-acp/dist/index.js` from this package's `node_modules` (never `PATH`) | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` | model through `ANTHROPIC_MODEL` and the `model` option, reasoning through the `effort` option and `CLAUDE_CODE_EFFORT_LEVEL`, the text of its thinking through `CLAUDE_CODE_THINKING_DISPLAY`, system prompt through `_meta`, mode `default`, isolation `_meta` (below). |
| `codex` | `codex-acp` | `OPENAI_API_KEY` | model through `model`, reasoning through `reasoning_effort` (offered after a model is chosen). `permissionRequests: false`: it runs in its own default mode and asks the runtime nothing ([below](#what-each-adapter-asks-about)). |
| `opencode` | `opencode acp` | all default billing keys | model through `model`, reasoning through `effort`. No SSE for MCP servers: 2.5.1 reports none, and a preset that declares it starts no turn. For an older one that has it, set `capabilities: { mcp: { sse: true } }`. |
| `antigravity` | `agy acp --gemini-dir .gemini/ofs-runtime` | `GEMINI_API_KEY`, `GOOGLE_API_KEY` | model through `model`, reasoning through `thought_level`, system prompt through `_meta`, mode `default` ([more](#antigravity)). |

The machine config (read by another layer from `$OFS_HOME/config.yaml`) can override any
field of a preset or add an adapter; a new adapter must set `command`:

```yaml
adapters:
  claude-code:
    stripEnv: false          # my work credential is an API key
  example-agent:             # any other agent that speaks ACP
    command: example-agent
    args: [--acp]
    capabilities: { loadSession: true, permissionRequests: true, mcp: { stdio: true } }
```

## A message during a turn

A turn can be handed a message while it runs (`TurnRequest.onSteerable`, `src/harness/steering.ts`).
The driver sends it as `_session/steering`, a request outside the protocol's pages that Claude
Code, Codex and OpenCode share, and asks the agent to leave the message to the runtime when no turn is running
(`idleBehavior: promptRequired`). The answer says whether the message went into the turn
(`injected`). The turn's one `session/prompt` is then answered after it, so the turn's text, usage,
cost, limits, cut and permission rules are those of the whole turn, and nothing is added up.

It is used when the adapter declares `steering` and the agent reports `_meta.steering.supported` at
`initialize`: an older version of an agent is asked nothing. The presets of those
three declare it. `antigravity` and an adapter added by configuration do not, and there is no key for it. A message counts as not taken when the
agent says it has no turn for it, fails the request (with an error, or with `failed` as its answer),
or gives no answer within the grace of a cancel (10 s) after the turn ended. An agent that fails the
request is not asked again in that turn; one with no turn for it is, while the turn runs. A message
that was not taken, or not read, when the turn ends goes by the rule for an agent that cannot
([`execution.md`](execution.md#a-persons-message-to-a-running-task)). One that starts a turn of its own with the message has that turn cancelled.

**Taken is not read.** An agent takes a message also while it writes its last reply, and may end the turn
without a word about it. The runtime counts it as read, and so as delivered, when a model call that
began after it put something out: words, thinking or a tool call (`src/harness/model-calls.ts`). No agent
reports its model calls, so that one ended is read from what it does report:

- of every agent, a tool call that ends, while the model waited for it. One in the background, one of a
  subagent of Claude Code, and a web search or an image of Codex, which run inside the model call, do not count;
- of Claude Code and OpenCode, text under another id than the text before it;
- of Codex, the usage it reports after each call. The ids of its text do not serve: each part of one reply has its own.

`TurnResult.unreadMessages` says how many of the messages the agent took, counted from the last, were not read.
Where the reports leave it open, a message counts as not read, and the agent is given it a second time.

| Agent | A message during its last reply | What the runtime does |
| --- | --- | --- |
| Claude Code | Its adapter ends the turn only after a reply to the message, by its code | Delivered in the turn, by the id of that reply |
| Codex | Taken; a further model call may write nothing, and the turn ends | Not delivered; given to the next turn. Delivered when that call writes anything |
| OpenCode | A second cycle. It looks whether the session is active and only then hands the message over, by its code, so one at the very end can be taken with no cycle after it | Delivered in the turn, by the id of that cycle's text; without a cycle, given to the next turn |
| Antigravity | It is handed none during a turn | Given to the next turn |

What each agent did on 2026-12-24, in real sessions (a turn that ran `sleep 15` and then another
command, and one that wrote a long reply with no tool):

| Agent | `_session/steering` during the command | The same during the last reply | A second `session/prompt` during the command |
| --- | --- | --- | --- |
| Claude Code (`claude-agent-acp` 0.118.1) | Used in the turn's reply, after the command; one answer, with the whole usage | A second cycle; the prompt was answered after it | Taken in after the command; the first prompt was answered there with a usage of zeros, the second at the end |
| Codex (`codex-acp` 2.16.1) | The same | The prompt was answered with the usage of two model calls; the model wrote nothing about the message | Waited for the turn to end, then ran as a turn of its own |
| OpenCode 2.5.1 | The same | A second cycle; the prompt was answered after it | Refused: "Session already has an active ACP prompt" |
| Antigravity (`agy` 1.6.4, on 2026-12-25) | "Method not found" | Not tried | Taken in after the command; the first prompt was answered at once with the usage so far, the second at the end with the rest |

## Environment

This section is about the **agent** process. The commands the runtime runs itself (a stage's
`x-ofs.checks`, a gate's `x-ofs.openIf`, a proof command, a benchmark task's checks) are under a
different rule, built the other way round: a fixed list plus the names the machine passes
through, not the whole environment minus a few names. See [`config.md`](config.md); a proof
command also never gets the model credentials ([`proof.md`](proof.md)).

The agent's environment is the parent's environment minus:

- the adapter's `stripEnv` (default on), so a subscription credential (for Claude:
  `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`, or the machine login) is used
  rather than API credit;
- the markers a Claude Code session sets for its children: `CLAUDECODE`,
  `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_AGENT_SDK_VERSION`, `CLAUDE_CODE_SESSION_ID`,
  `CLAUDE_CODE_HOST_SESSION_ID`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_SESSION_ATTENDED`,
  `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_PID`.

Provider routing is kept (`ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`,
`CLAUDE_CODE_USE_VERTEX`, `AWS_*`, `CLAUDE_CONFIG_DIR`, ...), with one exception: a gateway's
`ANTHROPIC_BASE_URL` and the `ANTHROPIC_AUTH_TOKEN` that authenticates against it are one
credential, so `stripEnv` governs the two as one (decision 228). When it names **either** half
and the parent holds that half, both halves go — a list of `[ANTHROPIC_AUTH_TOKEN]` and one of
`[ANTHROPIC_BASE_URL]` have the same result. A pair the parent does not hold is untouched, so a
base URL without a token is routing and stays. After the adapter's `env` has been applied, a
pair that was taken apart is checked once more on the environment the child really gets: a
route that `env` brought back without its credential is dropped, while a credential without a
route is kept, because it reaches the provider's default endpoint.
`OFS_AGENT_SESSION=1` is set in every agent process so runtime commands can tell an agent runs
them.

How the marker list was found: on a machine where the runtime itself ran inside a Claude
Code session, the Claude adapter answered `session/new` and a prompt both with the full
inherited environment and with the list above removed, so no variable had to go for it to
work. But with the full environment `session/new` offered an extra agent persona of the
parent app; with the list removed the session looked exactly like one started from a clean
environment. The list removes what ties a child to its parent session (the parent's session
ids and messaging socket, the entrypoint and SDK identity, which the Agent SDK only sets
when they are absent). Other host settings variables (for example `CLAUDE_CODE_SIMPLE`,
`CLAUDE_EFFORT`) pass through unchanged; their effect on the child was not tested. The runtime never signs in, never stores a credential and never prints
environment values.

## Signing in

The runtime signs nobody in: it starts the agent's own program, which uses whatever sign-in that
agent has here. `ofs doctor` opens one session per adapter, with no prompt, and says per adapter
whether a sign-in is there, without trying it with a model (see [`cli.md`](cli.md)). One entry per case, with the exact
config and whether it was ever run with a real credential:

| Case | Config | Run with a real credential |
| --- | --- | --- |
| **The agent's own sign-in on this machine.** Sign in to the agent as you normally do (`claude`, `codex`, `opencode`, `agy`). | Nothing. The default `stripEnv` removes only billing keys, and the agent's own stored login is a file, not an environment variable. | **Yes**, Claude Code on macOS: every real run of this repository. Codex and OpenCode: their own logins, see the README's adapter table. Antigravity on macOS: [below](#antigravity). |
| **A subscription token in the environment**: `claude setup-token`, exported as `CLAUDE_CODE_OAUTH_TOKEN`. | Nothing. `CLAUDE_CODE_OAUTH_TOKEN` is in no `stripEnv` list and reaches the agent unchanged. | **Not run.** A deterministic test checks that the variable reaches the agent while `ANTHROPIC_API_KEY` does not. |
| **An API key in the environment** (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`), for example an employer credential. | `adapters.<type>.stripEnv: false` in `$OFS_HOME/config.yaml`. This changes one thing: nothing is removed from the agent's environment any more, so **every** turn of that adapter bills the key instead of a subscription, and a key left in your shell is used without a further word. Name the variables instead of `false` to keep one and drop the rest (`stripEnv: [OPENAI_API_KEY]`). | **Not run.** |
| **A gateway**: `ANTHROPIC_BASE_URL` with `ANTHROPIC_AUTH_TOKEN`. | `adapters.claude-code.stripEnv: false`. The two are one credential and travel together (above): with the default list both are removed and the agent falls back to the machine's own sign-in; with `false` both are kept and the gateway is used; a list naming either half removes both. Setting only the base URL under `adapters.<type>.env` does not route the agent there while its token is being stripped: half a pair is dropped again. | **Not run.** |

```yaml
# $OFS_HOME/config.yaml: bill an API key, or use a gateway, with the Claude adapter
adapters:
  claude-code:
    stripEnv: false
```

Which of the agents a worker that names none runs on is chosen from the same variables, by name
([`config.md`](config.md#which-agent-the-runtime-uses)); they can be written in `$OFS_HOME/.env`
instead of the shell. A key the adapter's `stripEnv` removes chooses nothing, since it never
reaches the agent.

A machine with none of these: the agent's program is installed but nobody is signed in. Then
`ofs doctor` reports that adapter's own error before any turn is paid for, and a run fails with
`auth-required` (below).

## Sessions

Per `sessionKey`, in order:

1. A live session of this driver (same adapter, workspace, process, model and reasoning level):
   reused, `resumed: true`. When the worker's model or level changed since its last turn (a role
   edited while the task runs, [config.md](config.md#when-the-config-is-read)), step 2 loads the
   session again and configures it.
2. A `SessionTable` record for the same adapter and workspace, and the adapter declares and
   the agent reports `loadSession`: `session/load` with the same `_meta` and MCP servers as
   `session/new`, `resumed: true`. History the agent replays during the load is ignored.
   If the load fails with a protocol error (for example the session is gone), or the loaded
   session cannot be configured as the turn asks (a `config` error: ACP lets `session/load`
   report fewer config options than `session/new` did, so a model or a reasoning level the agent
   offered then may be unselectable now), the driver reports a `load-failed` event and goes on
   with step 3 — a task that asked for a reasoning level (`ofs run --effort`) is continued in a
   new conversation rather than failed on being resumed (decision 400). The abandoned session
   is left to the process rather than closed: `session/close` is a tidy-up, and one whose timeout
   takes the process down would cost the task the very recovery this is. Anything else —
   the agent exited, a timeout, nobody signed in — fails the turn, since another session would not
   answer it, and so does any failure on a process that has already exited: asking a dead process
   for a session would replace the real cause with a closed-connection error (401).
3. `session/new`; the first prompt gets the worker prompt (for `prompt` adapters) and the
   executor's `replayContext`. `resumed: false`.

After a session opens the driver selects the adapter's `mode`, then `harness.model`, then
`harness.reasoningLevel`, and checks each value the agent reports back. A model or reasoning
level the agent does not offer fails the turn with a `config` error that lists what it
offers — but only when the agent answered the request: one that exited, timed out or is not
signed in while it was asked is reported as that, and not as a model to fix (401). When the
agent resolves a model name itself (Claude turns `claude-haiku-4-5` into `haiku` through the
config option) the event reports what it chose: an option that moves to a name it did not hold is
the agent saying it took the request. An answer that leaves the name the option already held
fails the turn, whatever the agent lists and however the id reached it, because that reply is
the same from an agent that resolved the id and from one that ignored it — and no turn may run
on a model nobody asked for (399). For
Claude the model is also passed as `ANTHROPIC_MODEL`, which selects the exact id — and that id is
what the turn is recorded as running on, because a picker's name can stand for several versions
of a model and the prices are keyed by the id (`claude-haiku-4-5` is in the built-in table, the
`haiku` the option reports is not).

The driver reads the level off the worker it is given; which level that is, the executor
decides, highest first: the level the task asked for for the worker's role
(`ofs run --effort`,
[`cli.md`](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json)),
the role's `reasoningLevel` in the machine config, the worker's own `harness.reasoningLevel`
from the factory files, and last the level the agent uses by default. No list of levels is kept
anywhere, because every agent has its own: whether the agent offers the word is settled here and
only here. What is checked earlier is the **shape** of a level a person types — `ofs run
--effort` and `start_task` refuse one that is empty or is not a plain word, before the task is
created (decision 397) — and nothing else about it.

**A model the agent's own list does not know yet.** Claude Code offers its `effort` option only
for the models in its list, and a model published after the installed agent is not in it: the
model answers, and no level can be selected for it. So the Claude adapter also starts the agent
with the level in its environment (`reasoningVia.env`, as `modelVia.env` does for the model;
decision 440). When the agent offers the option, nothing changes: the level is selected and
checked as above, and a word the option does not list is still refused. When it offers none, or refuses a level its own list still showed (it takes the option away a
moment after the model changes), the
turn runs with the level from the environment, the `config` event says `via: "env"`, and the
turn reports the worker's level as `selected` (decision 847): it is the level the
runtime passed, which the agent does not confirm, so a mistyped level is not caught for such
a model. An adapter without `reasoningVia.env` refuses the turn as before.

Once the session is configured, the driver **reads the level back** from the same option the
selection uses (`reasoningVia`, for every adapter that has one, `reportedReasoning` in `options.ts`),
whether or not it selected anything: `TurnResult.reasoning` is `{ level, source }`, the level
the agent reports for the session, `selected` when that level is the worker's `reasoningLevel`
(compared without case) and `default` for any other level, the agent's own. An agent that
offers no such option, or reports no value for it, has none: the field is absent, nothing is
guessed, and every reader says "not reported" — but for a level that went by the environment
(above), which is recorded as passed. A session the driver keeps follows the agent's
`config_option_update` notifications, during a turn and between turns, so the next turn
reports the level the agent last announced (a level that went by the environment stays when an
update lists no reasoning option); a session it loads again (`session/load`) is read
again, so a level that changed between two turns of one session shows on the second. The
options of a load are the answer's `configOptions`, or, when the answer leaves that optional
field out, the last `config_option_update` the agent sent while it loaded. While the session is
configured the driver keeps whichever came last, a `config_option_update` (an agent may announce
a level while it answers `session/set_mode`, whose answer carries no options) or the answer to
`session/set_config_option`; every selection step compares with those, and the model and level
are read from them (`ConfigWatch` in `turn.ts`). An answer does not replace an update that
reached the driver while the answer was awaited: the update is newer. An update the agent sends
for a session before the driver has claimed it (right after the `session/new` answer) is held
by the process and handed over when the driver attaches to the session. So when the agent moves
its level while it switches mode, the worker's level is selected again. When it opens or loads a session, before
the prompt, the driver calls `TurnRequest.onSession` with the session id, the action, the
model and the level, and the executor writes `session.configured` at once, so a turn that
fails still leaves its level. A reused session calls it (action `reuse`) only when its level
differs from the one last recorded for it, by a report or a turn's result: the agent changed
it between turns, or it changes it during the turn, which is reported at once, so a turn that
then fails still leaves the new level. A `config_option_update` on a live session also replaces
the model (unless the worker pins it in the environment), and a level it changes is the
agent's own, `default`, even when its name matches the level the worker asked for. When selecting the session's settings fails, the driver calls it with
`configured` false and the model and level the agent last gave, the level never `selected`
(the level is selected last, so the selection did not stand), then fails the session: a new
one fails the turn, a load may be followed by a fresh session. The
executor also records the level on the events the turn writes when it returns
([`events.md`](events.md), decision 405), apart from the level the task asked for.

Which ids an agent accepts depends on the account and changes over time, so the list belongs
to the machine, not to this document. `ofs models <adapter>` prints it: `listAdapterModels`
starts the agent the way the driver does (same `stripEnv`, `env` and `sessionMeta`; the
runtime signs nobody in), opens one session in an empty temporary directory, reads the
`modelVia` config option of that session — ids, labels, groups and the current value as the
default — and closes the session (`session/close` when the agent offers it) and the process.
It sends no prompt and no MCP server, selects no mode, and removes the directory afterwards. An
agent that reports no such option has no model list. The same session's `reasoningVia` option is
read in the same pass, so the command also prints the reasoning levels the agent offers for that
session's model ([`cli.md`](cli.md#ofs-models-adapter---model-id---json)). With
`ofs models <adapter> --model <id>` the model is given to the session first — in the process
environment when the adapter has one, **and** through the model config option when the agent
reports one — because an agent may offer its reasoning levels only for the model in use. A turn
decides the same way, with the same function (`selectedModel`) and the same messages, so the
command neither reports a model a turn could not get nor refuses one a turn would take. The
environment is a request and never proof: an agent that ignores the variable, or cannot resolve
what it holds, keeps the model it had, so its picker is asked too and has to move for the id.
Only an agent that reports no picker is taken at its word; the command then prints the id it was
given beside the fact that the agent reports no model, never one for the other
([`cli.md`](cli.md#ofs-models-adapter---model-id---json)).

One agent process serves all sessions of the same adapter, workspace (realpath) and
model-environment value. Turns of the same `sessionKey` run one after another. After each
turn the record is written to the `SessionTable`. `close()` stops every process: stdin is
closed, then SIGTERM, then SIGKILL, and finally what is left of the adapter's own process
group (the adapter is started in its own group so its children go too).

`closeTask(taskId)` stops, the same way, the processes that only this task's turns used
(`TurnRequest.taskId`); a process another task's turns also used keeps running until that task
is closed too. The executor calls it when a run of the task ends, so no agent process outlives
the run that started it ([execution.md](execution.md#agent-processes-end-with-the-run)). The
session records stay, and the task's next turn takes step 2 or 3 above.

`TurnResult.sessionId` is the ACP session the turn ran in. `TurnResult.model` is the model in use: the requested id when
the adapter takes it from the environment (Claude), else the value the agent reports for its model option.

### When the runner is killed

On macOS and Linux what an agent started ends with its runner, however the runner ended: `kill -9`
of the runner alone, or of its whole process group (479). The table names what is not
reached. Each agent process has a **watch**, one small shell that sleeps until its input ends and
does nothing during a turn. Only the runner holds that input open, as for a command
([`execution.md`](execution.md)). When it ends, the watch stops the agent, looks up its processes
with `ps`, asks each to end (SIGTERM) and kills what is left after about three seconds. The watch
also holds the runner's end of the agent's input, so an agent, which exits when its input ends, does
not do so before the watch looks. One that ends in that instant for another reason counts as a parent
that had already ended.

| What the agent started | When the runner is killed |
| --- | --- |
| A child in the agent's process group (the agent CLI of the Claude adapter) | Ended, by the group |
| A child in a process group or session of its own, while every parent between it and the agent lives | Ended, by the chain of parents, with everything in its group. The shell a built-in harness runs a command in is one: Claude Code's was seen so with `ps` (2.1.351, macOS); Codex's and OpenCode's are so in their public source as of 2026-12-24, which was read and not run |
| A process outside the agent's group with a parent in between that had already ended: a daemon, and also **a dev server or watcher started with `&` or `nohup` from a tool's shell that has since returned** | **Not reached**, and it goes on running. It is a child of the system by then, and nothing `ps` shows leads back to the agent. A mark in its environment would, but looking for one means reading the environment, and so the credentials, of every process of the person |
| Something another service started for the agent (a container) | **Not reached**: it was never the agent's child |

Where `ps` is missing or does not take `-A -o` (a slim Linux image), only the agent's process group
is ended.

When an agent exits while its runner lives, by itself or because the runner closed it, the watch asks
whether anything is left in its process group, without `ps`, and is done when nothing is. Else it ends
what is left of that group and nothing outside it, and kills what has not ended after about
half a second.

**On Windows** the watch is a small program that holds the agent in a job object
(480). Windows itself counts what the agent starts as the job's, whatever becomes of
the processes in between. When the runner is gone, or the agent has exited, the watch ends the whole
job at once, without asking: a detached process and a dev server left in the background too, and
also after a `close()`. If the watch itself is killed, Windows ends the job, and so the agent. A
program that asks to leave the job (`CREATE_BREAKAWAY_FROM_JOB`) is refused by Windows.

The program is C# source in the runtime, built by the compiler of the .NET Framework 4 that is a part
of Windows, into `%LOCALAPPDATA%\ofs-runtime`, once for each person and each version of the source.
Nothing waits for it: the first agent starts, and is watched once the program is built. When the
program is gone at an agent's start (removed, or taken by a virus scanner), it is built again in the
same way. What is not reached:

- A runner killed, or an agent that exited, before the watch had hold of the agent: while the
  program is built the first time, and for the moment it takes to start after that.
- A process the agent started before that, through a parent that had already ended by then.
- What another service started for the agent: a container, a scheduled task, a process with raised
  rights.

Where the compiler is missing or a policy of the machine forbids the program, the agent runs all the
same, without a watch, and the runner writes one line to its standard error, `ofs: nothing watches the
agents of this process`, with the reason. Then Node still ends the agent itself with its runner, and
what the agent started may go on running. A build that failed is not tried again before the runner is
started again. `ofs doctor` has a line for it on Windows, `agent watch`, for whoever does not see
that output: it builds the program if it is not there, starts it on a process of its own, and says
`held` or, as a warning, the reason (481).

### The times of a tool call

The collector (`turn.ts`) records up to four times on a tool call of `TurnResult.toolCalls`, as ISO
8601 text read from the clock of the driver's process (381):

| Field | When |
| --- | --- |
| `startedAt` | The call was first reported, whatever reported it: a `tool_call`, a `tool_call_update` or a permission request |
| `begunAt` | The call, first reported as `pending`, was reported as `in_progress`. Absent when the first report said so already, and when its adapter never does |
| `endedAt` | The call first reached a final status, `completed` or `failed`. A later update of a finished call does not move it, and a call that never reached one has no `endedAt`: the driver does not invent an end |
| `permissionAt` | The permission policy answered the agent's request for the call |

They travel in `TurnResult`, are stored with the turn (the `tool_calls` of the `turns` table),
and the executor writes their sum into `turn.completed` and each `permissionAt` into its
`permission.decided` as `decidedAt` ([events.md](events.md#where-a-turns-time-went)). Every one
is optional when read: a turn stored before the runtime recorded them, and a tool call of the
scripted agent whose script gives none, carry no time. What the times say depends on the agent:
they are when the agent **reported** a call and its end, and an adapter that reports a call only
when it has finished gives that call no duration. The first report can come when the agent begins to
**write** the call. So where a task's time went
([cli.md](cli.md#where-a-tasks-time-went-ofs-show-task---times)) counts a call from the latest of
`startedAt`, `begunAt` and `permissionAt`; of a call that has neither of the last two, the time in
which it was written cannot be told apart and is in the command. `toolMs` counts from `startedAt`. Not verified against a real agent yet: the
tests use the mock ACP agent (`@calls`) and the scripted agent.

What a call says its command is (`rawInput.command`) wins and holds: the title stands in only
until the call states its own, so an update that carries no raw input cannot put `Bash` in place
of the command a reader of the running turn is watching. While no raw input has arrived, a later
title does replace an earlier one, since the title is all there is.

A turn request may carry `onToolCalls`. The collector calls it with every call of the turn so far
when a call is first reported, when its command turns out to be another one than it first said (an
adapter may report the tool's name first and the command it runs in an update), when the policy
answered its permission request — the answer is on the record before the call is published, so a
refused call is never published as one that is running — and when it reaches a final status. The
executor uses it to record the turn while it runs, so that a report of where the task's time went
can split a turn that has not ended ([cli.md](cli.md#a-turn-that-is-running), 394). The
listener keeps the calls in memory and writes them to the store at most once every two seconds and
never waits for another process's writer, so an agent's messages and the cancel watcher never wait
on a call of their own; a write that did not happen is tried again. A listener that throws is
ignored: the turn is the agent's work, not the recording of it.

`TurnResult.text` is the agent's message text of the turn: the message segments
(separated by tool calls) joined by a blank line, so a trailing `ofs-result` block is kept.
`usage.inputTokens` includes cached input; `usage.cachedReadTokens` and
`usage.cachedWriteTokens` are the parts of it the agent reported as cached reads and cache
writes. `usage.costUsd` is the cost the agent reported;
the Claude adapter reports a running total for the session, so the driver reports the
difference to the total before the turn (verified: 0.0185 then 0.0319 USD reported, 0.0133
attributed to the second turn) and keeps the total itself in `usage.sessionCostUsd`. The total
before the turn is kept with a live session. For a session that is loaded again it is read from
the task's log, the last one the log holds for that session (`previousCostIn` in
`src/harness/turn-usage.ts`); when the log holds none, the whole figure is the turn's. A total that fell is taken whole too: the
agent started its count again. One that started again and passed the earlier total within one
turn cannot be told from one that went on, and that turn then reads too low.

Before that change (turns without `usage.sessionCostUsd`) the total was kept with the live
session only, so turns after a loaded session were over-reported: the first turn after a load
(a rework after a gate answer, a restart of the runtime, `ofs resume`) was recorded with the session's running total, and tasks reworked after a gate answer read too
high. Past records are not rewritten. The log alone shows which turns can be affected: a
`turn.completed` with a `usage.costUsd` and no `usage.sessionCostUsd`, which is the first of its
`sessionKey` after a `session.configured` with the action `load`, and whose cost is not below the
session's total before it. That total is the sum of the `costUsd` of the session's earlier turns,
counted anew from each turn that followed a load. The spend report counts such a turn with its own
share and says how many it read so ([ui/metrics.md](ui/metrics.md#spend-and-efficiency)), and
`scripts/correct-models.mjs` counts as it does; every other cost number adds up what was recorded. A load from before `session.configured` was an event cannot
be told from the log, and its turn counts as recorded there too.

An agent that reports tokens but no cost (`codex`) gets `usage.estimatedCostUsd` instead, with
the prices it used in `usage.estimatePrices`, when the turn's model has a price
([config.md](config.md#token-prices-and-the-estimated-cost-of-a-turn)). It is a field of its own:
a reported cost is never overwritten and never estimated over, and a turn with neither stays "not
reported" ([events.md](events.md#what-a-turn-cost)). The model priced is the one the turn records
— what the agent reported for its model option, else the worker's `harness.model`.

### What came back

When a request has `results` (a place to put contents, which the executor gives for every turn of a
stage, an edge or a gate), the collector keeps what `TurnResult.toolCalls` leaves out, and
`TurnResult.conversation` lists it in order. Where it is kept and for how long is in
[events.md](events.md#what-came-back-in-a-turn).

- **A result** is what the agent reports with the call's final status: the `content` of ACP; where that
  is empty, what the command wrote according to `_meta` ([below](#a-command-in-_meta)); and where
  there is none of that either, the agent's `rawOutput`. What a call shows before its end is what it is
  about to do and is not kept, but for a change to a file: when the call succeeds and its end has no
  `content`, that change is what came back. A call without any of these has `nothing`. A `change`
  over 500 KB is cut like any text and is then no JSON any more.
- **An exit code** is kept when `_meta` gives one, and of a call of the kind `execute`, `read` or `search`
  when `rawOutput` does.
- **Size.** A text up to 500 KB (500,000 bytes) is kept whole. Of a larger one the first and the last
  100 KB are kept, with a note where something was left out, and up to 100 KB of the lines
  between that report an error. A picture is kept up to 2 MB; of a larger one only its size is.
- **A thought** is recorded with when it began and when the agent went on to something else. Agents say
  nothing before the first words of a thought, so after a call or a to-do list it began when that ended,
  unless the agent wrote words in between; else with its first words. One that lasted until the turn
  ended has no end of its own. Where the agent is known to send a summary of its thinking (the
  presets `claude-code`, `codex` and `antigravity`), the record says so, and its first thought in a turn
  began with the turn when nothing else came before it. Nothing is said of any other agent, nor in turns recorded
  before this was.
- **Secrets** are replaced before anything is written or cut: the values of the variables of the
  runtime's environment and the adapter's `env` whose names say token, key, secret, password, auth,
  cookie or credential, and what has the form of a known token. A value under six characters is not
  looked for, since it would garble every text, and a secret in a picture is not found.
- **Values with a telling name** are replaced too: what follows `secret_access_key`, `secret_key`,
  `private_key`, `client_secret`, `password`, `passwd` or `passphrase` and a `:` or `=`, however the name is
  written (`SecretAccessKey`, `DB_PASSWORD`), in JSON, a settings file or code. A bare value that reads
  as code stays: a type such as `string`, `$NAME`, a call, an object, a member of `req`, `config` and the
  like, a placeholder in `<…>`, and after a space a word of letters that ends in `;` or `,`
  (`password: KeyObject;`). JSON stays JSON. A value printed without its name is not noticed.
- **Secret files** are known by their name: `.env` and `.env.*` (not `.env.example`, `.sample`,
  `.template` or `.dist`), `.pem`, `.key`, `.p8`, `.p12`, `.pfx`, `.jks` and `.keystore`, SSH keys
  (`id_rsa` and the like), `.netrc`, `.npmrc`, `.pgpass`, `.git-credentials`, `credentials`,
  `credentials.json` and `auth.json`. When a call or its command line names one, its result is not
  kept, nor its input unless it reads or searches. In a command line some words count only by their
  place: a bare `credentials` where a program that prints files is given it (`cat`, `head`, `sed`), after
  a `<`, or after a `cd` into a folder such as `~/.aws`; a word like `.a.key` unless it is a filter (of `jq`,
  or after `--jq`) or inside a longer text; the file of `--env-file` when the line also prints the
  environment (`docker compose config`, `env`, `printenv`, `process.env`). The word a search looks for
  never counts. A search with neither input nor location is judged by the file its title ends with
  (`Search for 'x' in .env`). A search over many files loses the lines of such a file. A script that prints one
  without naming it is not noticed.
- **Never in a log.** No content goes to `onEvent`, to an error or to the turn watch. When a content
  cannot be written, the record says so and the turn goes on. When the turn's file is gone at its end,
  the record says of everything that was in it that it could not be kept.

What each adapter gives. The forms are held by tests with scripted reports, and each of the four was
seen on macOS on 2026-12-25 in short live turns: one with a read and some thinking, and one with a read, a
search, a command that succeeds, one that fails, a changed file and a new one
(`test/real/thinking.test.ts` and `test/real/results.test.ts` run one turn of each):

| Adapter | Results | Thinking, to-do list, helper agents |
| --- | --- | --- |
| Claude Code | `content` (text, changes, pictures); the exit code of a failed command from the words its result begins with; none is sent for one that succeeds | All three. Thinking as a summary, because the preset asks for it (below) |
| Codex | `content` for a change; for a command, a read and a search `_meta`, with the exit code ([below](#a-command-in-_meta)); else its output fields in `rawOutput` | Thinking as headings of a few words each, and none in a short turn; the plan when it sends one; no helper agent is named |
| OpenCode | `content`, else `output` of `rawOutput`, with the exit code of its `metadata`. A new file has no change, only the words that it was created; its text is in the call's input | Thinking in full, from the models that give it; the plan when it sends one; no helper agent is named |
| Antigravity | `content`, with the exit code of `rawOutput` | Thinking as a summary of a few sentences; the plan when it sends one; no helper agent is named |
| Any other | What it sends in the fields of ACP; one that sends none has `nothing` for each call | The same |

#### A command in `_meta`

An agent whose client runs no terminal for it may report the command's terminal in the `_meta` of its
tool call reports. The runtime reads these fields of any agent that sends them; a field of another
form is ignored:

| Field | What is read |
| --- | --- |
| `terminal_output_delta`, `terminal_output` | `data`: what the command wrote since the last report. The pieces are joined, and secrets are replaced and a long text is cut in the whole |
| `terminal_exit` | `exit_code`; `null` is none |

What `codex-acp` 2.16.1 sent in live turns (Codex 0.179.0). Each call is a `tool_call` with `in_progress`
and one or more `tool_call_update`:

| Call | At its start | After it |
| --- | --- | --- |
| A command | kind `execute`, the command as title and in `rawInput.command` (as `/bin/zsh -lc '…'`), `content` with only a `terminal` | `_meta.terminal_output_delta` in one or more updates, `_meta.terminal_exit` with the final status, no `content` and no `rawOutput` |
| A command that prints one file | kind `read`, title `Read file '<path>'`, the file in `locations`, no `rawInput` | `_meta.terminal_output_delta`, and `rawOutput` with only `exit_code` |
| A command that lists files | kind `read`, title `List files`, no `locations`, no `rawInput` | the same |
| A command that searches | kind `search`, title `Search for '<words>' in <file or folder>` by its last name, no `locations`, no `rawInput` | the same; one that finds nothing has only `rawOutput` |
| A change to files | kind `edit`, title `Editing files`, a `diff` for each change in `content`, the files in `locations`. A new file has `oldText: null`, a deleted one an empty `newText` | the final status alone |

So the record of a Codex read or search has no input, and a listing is recorded as a `file`. What a
command writes at once is missing when it writes more later: of `echo one; sleep 2; echo two` the adapter
sent only `two`, in two turns of two, and nothing says that a part is missing. With a `sleep 1` before it, the
first line came. A command that is still running when its turn ends is recorded with what it wrote until
then, and no exit code.

#### While a turn runs

**What a command writes** is also held while it runs, so that the control room can show the newest of
it (`live-tail.ts`). It comes only from an agent that sends the `_meta` fields above before the
call ends: of the adapters here that is Codex. Of any other the page says that the call runs and for how long.

- The last 8 whole lines are given, each cut at 400 characters. A line that is not ended yet is not
  given, since a secret in it could not be found.
- Secrets are replaced as in a result. Nothing is given of a call that names a secret file, nor once a
  private key began in what it wrote.
- It is written with the running turn ([events.md](events.md#the-turn-a-runner-is-running-now)) and
  goes with it. The result is kept from the whole of what was written, not from this.

**What the agent thinks** is held too, when results are kept, and written with the running turn: each thought with its
place among the calls, and the one under way as far as its last whole word, since half of a secret
could not be found. Secrets are replaced. The newest 64,000 characters are held; the whole is in the
record once the turn has ended. Once an agent has thought in a turn, it is taken to think again from the
moment its last call or to-do list ended until something comes from it, and that thought has no words yet.
An agent whose preset says that it sends its thinking (`claude-code`, `codex`, `antigravity`) is taken to
think from the beginning of the turn. Of any other nothing is shown before its first thought.

**Asking for the thinking.** Codex, OpenCode and Antigravity send what they give unasked. Claude Code
sends its thinking without the text, so the preset `claude-code` sets
`CLAUDE_CODE_THINKING_DISPLAY: summarized` for its adapter, which asks for the text and leaves the choice of when to think
to the model, as it is without it. In one turn each way (Sonnet 5.5 at `medium`, a file read and a
small sum) it was 198 output tokens and 3.9 s with it, 209 and 5.0 s without; on Haiku 4.5 908 and
7.7 s, 940 and 7.6 s: no cost beyond what two turns differ by. `omitted` under
`adapters.claude-code.env` in the machine config turns it off. The thinking of its helper agents is
not asked for.

## Errors

Failures are `HarnessError` with a `code`: `spawn-failed`, `agent-exited` (with exit status),
`auth-required` (ACP `auth_required`, or a turn whose only text is a sign-in complaint; the
message tells the user to sign in to that agent themselves), `capability-mismatch`
(unknown harness type, or declared capabilities the agent's `initialize` does not report),
`timeout` (a setup request, or a turn cut by one of its limits — then the error also carries
`cut`), `cancelled` (the request's `AbortSignal`), `config`, `usage-limit` (below; the error also
carries `limit`), `protocol`. On a cut or an abort the
driver sends `session/cancel`, answers further permission requests of that session with
`cancelled`, waits `cancelGraceMs` and kills the process if the agent does not stop. When the abort is a stop of the
task (`ofs stop <task>`), the session is recorded although its turn did not end, so the turn is asked
again in that conversation; an agent that no longer has the session gets a new one.

## Usage limits

A turn an agent refuses because a usage or rate limit is reached is `usage-limit`, and its task waits
([execution.md](execution.md#an-agent-at-its-usage-limit)). One module knows how each preset says it
(`src/harness/limits.ts`): what the protocol says comes first, the agent's sentence second.

| Agent | A limit is | When it resets |
| --- | --- | --- |
| `claude-code` | the error code -32003; else `errorKind: rate_limit`, or without a kind the sentence "You've hit your … limit" | `resetsAt` of the error's data, else the sentence: `resets Dec 24 at 11am (America/Los_Angeles)` |
| `codex` | the error code -32003; else the sentence "You've hit your usage limit" | `resetsAt` of the error's data, else the sentence: `try again at …`, `try again in 2 hours` |
| `opencode` | an `errorName` that is a limit of the account (`provider.quota`, `provider.rate-limit` and three more) | `retryAfterMs` of the error's data |
| `antigravity` | a turn that ends as if it was done, with "⚠ Individual quota reached." or "⚠ Third-party quota reached." at the beginning of its last line | the same line: `Resets in 124h22m23s` |

The row of `antigravity` is from
[public](https://github.com/can1357/oh-my-pi/issues/20247)
[reports](https://github.com/google-antigravity/antigravity-cli/issues/2116) of `agy` and was not tried
here: no quota was used up for it. Its "Resource has been exhausted" is a failure, because
accounts with quota left get it too.

Everything else is a failure as before: a message that names a limit of something else (tokens, a
file's size), a sentence this does not know, and every refusal of an adapter that is not one of the
presets. A time without a zone is read on this machine's clock, a date without a year as the nearest
such date, and a time without a day as the next such time, or as the one that passed within the last
hour; a sentence without a time it can read gives none.

A refused turn keeps its session: it is recorded although no turn completed, and the turn asked after the
wait goes on in it, with its whole first prompt when the refused turn was the first.

**What an agent reports of its limits.** Claude Code and Codex send `quota/status_update` with their
windows; the driver keeps the last one of each agent process, and each turn's result carries it
(`limits`: for each window `id`, and where the agent says them `label`, `window` as an ISO 8601
duration, `usedPercent` and `resetsAt`). It is recorded on `turn.completed`
([events.md](events.md)). OpenCode sends nothing of the kind through the protocol, and Antigravity is
not known to, so their turns have no `limits`; the runtime does not look for them elsewhere, and never reads a sign-in, a token or a
file of an agent's own for it.

## Permission policy

Every `session/request_permission` is answered from one policy, the same for every agent, after
the rules of the kind of the turn in flight ([below](#the-kind-of-the-turn)). Nothing is shown
to a person and nothing waits for one.

The policy covers what an **agent** asks to do. The commands the factory itself declares and the
runtime runs — a stage's `x-ofs.checks`, a gate's `x-ofs.openIf`, a command stage's `x-ofs.run`
([execution.md](execution.md)) and the proof commands of an approved plan — are **not** under
it. They are the factory author's, read by whoever reviews the factory files, and they run as
the person who started the runtime, with the cleaned environment of [config.md](config.md). A
policy that denied them would be a guard against the author's own words; what limits them is
that a person reads the factory (and, for a proof plan, approves it at a gate).

A policy is data:

```yaml
default: deny            # when no rule matches
mode: extend             # overrides only: extend (append rules) or replace
rules:
  - action: deny         # deny rules win over allow rules
    kinds: [execute]     # ACP tool kinds; omitted = any
    location: outside    # inside | outside the task workspace; omitted = anywhere
    commands: ['\bterraform\s+apply\b']   # regexes searched in the command line
    tools: ['^mcp__deploy__']             # regexes searched in the tool name
    paths: ['^secrets/']                  # regexes searched in the paths (workspace-relative when inside)
    reason: no deploys from agents
```

A request is `inside` when every path it names is inside the workspace (after resolving
symlinks); paths are the tool call's locations and path fields, and for commands the words
that look like paths (absolute, `~`, `..`). For a turn of a stage, the task's scratch folder and
the machine's temporary folder count as inside too ([below](#the-scratch-folder)), and so does a
[file of another task](#the-files-of-other-tasks) for a file tool that reads it. The default
policy:

- allow `read`/`search` inside, and `edit`/`delete`/`move` inside;
- allow `execute`, `fetch`, `think`, and `other` tools named `mcp__*` (the worker's MCP servers);
- deny `git push`; every `gh pr` and `glab mr` subcommand that **changes** a pull request —
  `create`, `edit`, `close`, `reopen`, `ready`, `review`, `comment`, `lock`, `unlock` (and
  glab's `update`, `approve`, `unapprove`, `note`) — and `gh api` with a method that is not a
  read (`-X POST`, `--method=PATCH`, …) or with a field or a body (`-f`, `-F`, `--field`,
  `--raw-field`, `--input`: `gh api` then sends a POST by itself, a GraphQL call included),
  which is the same write one level down; and every `gh stack` subcommand, because that
  extension pushes a branch it is given by name and opens pull requests by itself (decision 318). The runtime
  opens and updates the pull request of a task ([`delivery.md`](delivery.md)); reading one
  (`gh pr list`, `view`, `diff`, `checks`, `gh api` without a method, `gh run view`) stays
  allowed, because a reviewer and an implementer have reason to look (decision 298). A read
  that needs a field is refused with the writes;
- deny `gh pr merge`, `glab mr merge`, any `ofs ... answer` (an agent must not
  answer its own gate, `--as` included; also tools named like `ofs*answer`), `sudo`/`su`. The
  word `answer` counts when it stands alone, not inside a file's name or path, so a test run
  that names `near-match-answer.test.ts` is allowed (495);
- deny a destructive command (`rm`, `mv`, `dd`, `chmod`, `git clean`, a redirect to a file and
  similar) for a file or folder it changes outside the workspace, or one whose place the line does not
  tell ([below](#what-a-command-changes));
- deny the other commands that no agent of a task may run (decision 240): `ofs cancel`, `ofs pause`, `ofs stop <task>`, `ofs retry`, `ofs reopen`, `ofs accept`
  (decision 257), `ofs say`,
  `ofs improve`, `ofs improve dismiss` and `ofs improve compare` (`dismiss` and `compare`
  whatever follows them), `ofs complaints dismiss`, `ofs complaints take-out` and `ofs complaints fix`; `ofs improve --report`,
  `ofs improve list`, `ofs improve show`, `ofs improve diff`, `ofs complaints` and `ofs complaints <group>` only read and
  stay allowed, and so do the runner's `ofs stop` and `ofs resume`, which refuses an agent itself when
  the task is paused. `ofs` (or `ofs-runtime`) must be
  a word of its own followed by the subcommand, so a path such as
  `ofs-runtime/src/cli/commands/retry.ts` or `~/.ofs/…` does not match. Covered: `ofs cancel`,
  `npx [--yes] ofs cancel`, `npx ofs-runtime[@version] cancel`, `npm exec ofs -- cancel`,
  `./node_modules/.bin/ofs cancel`, `node …/cli/main.js cancel`, `node src/cli/main.ts cancel`,
  quotes around either word (`"ofs" "cancel"`, `ofs 'cancel'`), and the same inside
  `bash -c "…"` or after `&&`; also tools named like `ofs*cancel`, `ofs*pause`, `ofs*retry`, `ofs*reopen`, `ofs*accept` or
  `ofs_say`. It also refuses a commit message that starts with `ofs retry`, which is not a
  command; a search for the words is allowed ([below](#text-in-a-command-line));
- deny a request that names a path inside the runtime's state folder (`$OFS_HOME` as the
  runtime resolved it, and `~/.ofs` too when `OFS_HOME` points elsewhere), unless the path is
  inside the session's folder (decision 241) or the task's own scratch folder, or is
  [a file of another task](#the-files-of-other-tasks) that a stage's turn reads. The runtime puts the task's workspace inside
  the home (`factories/<id>/workspaces/<task>/<repository>`), and a judge's folder and the
  factory folder of a proposal's worktree too; the rest of a proposal's worktree is not the
  session's folder and is refused. What counts as naming a path: for a file tool, every path it
  reports, links resolved; for a command, every absolute or `~/` word, and every place the
  home's path (as given or resolved) is written in the text, up to the end of that word, so
  `-d @<home>/config.yaml`, `file:<home>/…/state.db?mode=ro` and `-C<home>` are seen. A
  relative path in a command (`../.ofs-workspace.json`) is not resolved, because the shell's
  current folder is not known: `cd ui && cd ..` must keep working. This covers the state stores
  (`factories/<id>/state.db`), the machine config (`config.yaml`, which declares the `delegates`
  that may answer a gate — [`cli.md`](cli.md#who-can-answer-a-gate) — so an agent can neither read
  nor add one), the run slots
  (`runtime.db`), the workspaces of other factories and every task folder's `.ofs-workspace.json`
  when they are named by absolute path. File tools outside the workspace were already denied by the last
  rule; this one also wins over an override that allows them. The rule's field, `under`, is not
  accepted in an override;
- deny command text that names the state another way (decision 242): `$OFS_HOME` or
  `${OFS_HOME}`, `OFS_HUMAN_NON_INTERACTIVE` anywhere, `OFS_AGENT_SESSION=`,
  `-u OFS_AGENT_SESSION`, `--unset=OFS_AGENT_SESSION`, `unset … OFS_AGENT_SESSION`,
  `$HOME/.ofs`, and `.ofs/config.yaml`, `.ofs/runtime.db`, `.ofs/factories` or
  `factories/<id>/state.db` at the start of a word. A `grep` for the bare names `OFS_HOME` or
  `OFS_AGENT_SESSION` stays allowed; one for `OFS_HUMAN_NON_INTERACTIVE` or `$OFS_HOME` is
  denied, and so is a proof command that names them (the plan check uses this policy).
  Setting `OFS_HOME=` is allowed, so an agent can try a command on a scratch home
  (`OFS_HOME=$(mktemp -d) ofs validate .`); `OFS_HOME=` with the real home, `~/.ofs` or
  `$HOME/.ofs` is still denied by the path rule or the `$HOME/.ofs` pattern;
- deny everything else (reads or edits outside the workspace, `switch_mode`, unknown tools).

`applyPolicyOverride(base, override)` applies the factory's `x-ofs.permissions` or the
machine config's override and reports invalid shapes or regexes as diagnostics. The driver
answers with a one-time option only (`allow_once`, `reject_once`): an "always" answer would
make the agent skip later requests. Every answer is recorded in `ToolCallRecord.permission`
and reported as a `permission` event, with its reason (`permissionReason`) and what decided
(`permissionRule`). The record of the call also keeps whose that rule or default is
(`permissionFrom`): `factory` for the factory's `x-ofs.permissions`, `machine` for the machine's
`config.yaml`, and `runtime` for the default policy and the rules of the turn; the event does not have it. What decided is `policy:<n>`, the n-th rule of the policy in force counted from 1 (the default
policy's rules come first unless an override replaced them); `turn`, a rule of
[the kind of the turn](#the-kind-of-the-turn); or `saved-output`
([below](#output-the-harness-saved)). There is none when the policy's default decided, or when a
rule allowed the request and the agent offered no one-time option to allow it with, which refuses
it. The executor writes both into
`permission.decided` ([events.md](events.md)), and `ofs show`, `ofs log`, the page of the task and
Metrics show the reason of a refusal (decision 1012).

#### What a command changes

The rule against destructive commands asks what a command itself writes, moves or deletes, and not
what else stands in the line (`permissions-targets.ts`, `permissions-place.ts`,
`permissions-scripts.ts`, `D-command-targets-1`).
The line is read into simple commands. A redirect is judged by the file it writes to; `rm`, `rmdir`,
`unlink`, `mv`, `shred`, `truncate`, `chmod`, `chown`, `dd`, `mkfs`, `find … -delete` and `git clean`
by the files and folders given to them, seen from the folder a `cd` before them leads to, with links
resolved. So `cat /etc/hosts > copy.txt` runs, and `cat copy.txt > /etc/hosts` is refused. A redirect
that writes nothing (`2>/dev/null`, `2>&1`) is not a write (decision 249).

In doubt the command is refused where the whole line would have been before: when it holds a
destructive word or a `>` anywhere and a path outside anywhere. In doubt is:

- a target with a variable, or with a pattern that may match a link the command follows. A target
  with a substitution (`$(…)`, backticks), `~user`, or a pattern that may match `..` (`.*`) is refused
  whatever else the line holds. No variable is looked up, but for `$OFS_SCRATCH` and
  `$TMPDIR` ([below](#the-scratch-folder));
- a target after a `cd` whose folder is not known, and after any `cd` in a line with a loop. After
  `cd x &&` the command runs in `x`; after `cd x;` it may also run where the line was before, since the
  `cd` may have failed, and it must be right in both. The same holds after `… | cd x &&`: only zsh runs
  the end of a pipeline in the shell itself;
- a line that is not understood in every part: a form the reader does not know, a shell, `eval`,
  `xargs` and the other cases of [the next part](#text-in-a-command-line), one that makes a link with
  `ln`, one that sets `HOME`, `PATH`, `CDPATH` or git's folders, zsh's group without a blank
  (`{rm x}`) and its `=rm`, a `find`, `chmod` or `chown` that follows links (`-L`), and a script that
  starts processes when it also holds a destructive word, a `>` right before a path outside or a
  variable, or, where the script names a folder to work in (`cd`, `cwd`), any `>` but that of an arrow
  function (`(x) =>`) or one before a parenthesis or a `;`. With such a `>` the folder the script is
  started in must be right too;
- a command with a destructive word or a `>` in its arguments, such as `timeout 5 rm x`: there any path
  outside in that command counts, also through a link, and the folder it runs in. Not for programs that
  take their arguments as text (`echo`, `cat`, `grep`, `jq`, `git commit`, `gh pr view`, …). A `>` alone
  does not count in `node`, `deno`, `bun`, `tsx`, `python` and `sed`; it counts in `awk` only in the
  statement of a `print`, and in `perl` and `ruby` only after a word that opens a file or runs a command;
- a program that is not known and is given a variable as a word of its own, or a substitution, right
  before an option or a path outside (`caffeinate $NAME -rf /x`), a `find` with such a word after
  `-exec`, and a substitution that holds a destructive word itself (`$(which rm)`): it may name a
  command, and a path outside after it (in a `find`, anywhere) counts;
- a program that writes where an argument says (`tee`, `cp`, `tar`, `sed -i`, `git reset`, an option
  `-o`, …) with such a place outside. Alone on the line these run, as before.

What a script does is not read: `python3 - <<'E'` and `node -e` may write anywhere
([what the rules do not catch](#what-the-rules-do-not-catch)). A command line with a backslash is not
read by its targets on Windows.

The refusal names what it refused, why, and where to write:
`destructive command outside the workspace; refused for /etc/hosts (it is outside the workspace);
write in the workspace, or in the scratch folder where the task has one, by a plain path`. That is the
reason `permission.decided` records. Metrics and `ofs show` count such refusals as one
reason, without the target.

For the whole line, a word with a shell expansion (`$HOME/x`, `"$(git rev-parse --show-toplevel)"`)
counts as a path outside, because the policy cannot know what it becomes. A word does not count merely
for one of these expansions, whose value is a number or a set of option letters (decision 1057): the
special parameters `$?`, `$!`, `$$`, `$#` and `$-`, and arithmetic `$(( … ))` whose inside holds only
digits, blanks, operators, parentheses and these parameters. This holds only when the rest of the word
is plain text: letters, digits, `_ . , + @ % -`, quotes, `\n`, `\r`, `\t`, a `name=` in front, and a `:`
before the first such expansion or at the end of the word (not `:&`). With anything else in it (a `/`,
another expansion, a glob, another backslash) the word counts as outside: `$?/../x` does, and
`$?:a:h:h`, which zsh reads as the folder above the current one. So does a word with `..`, because
`..$!` is `..` when no job runs in the background, and a word joined to a substitution. `$VAR`,
`${VAR}`, `$(command)`, `$@`, `$*` and `$0` to `$9` always count. Text in backticks is read word by word
like the rest of the command.

#### Text in a command line

The rules about commands look at commands. Two things in a line are text, and no redirect, path or
subcommand is read out of them (`permissions-text.ts`, decision 1013):

- the body of a here-document whose reader is not a shell, so that
  `cat > a.mjs <<'EOF'` may write a script that holds `=>`, `$x`, `//` or `"push"`;
- a quoted argument of `echo` and `printf`, and the quoted pattern of `grep`, `egrep`, `fgrep`, `rg`
  and `git grep`. Another quoted argument of a search may name a file, so it is text only when it
  holds no `/`, `~`, `$` or `..`.

What a shell would run inside them is no text: a quoted string or an open here-document with a
substitution (`$(…)` or backticks) is read as before. So is everything outside quotes.

When it is in doubt, the whole line is read as before (decision 1014). That is so
when the line holds: a shell, `eval`, `xargs`, `parallel` or `ssh` anywhere outside the text; a
program that runs its input or a file, or writes where its input says (`source`, `make`, `sudo`,
`crontab`, `patch`, …); a file it both names and starts, by itself or through a program known
to start another (`timeout`, `env`, `nohup`, `npx`, `ofs exec`, …); a substitution that names a file
the line writes; a script that starts processes (`child_process`, `subprocess`, `os.system`, …) or a
manifest with `"scripts"`, unless the line only writes and reads files; or a form the reader does
not know. Taking the text out only ever loosens: a deny rule must match the line with its
text and without it. A line with a path outside the workspace and one of `tee`, `cp`, `ln`, `rsync`,
`install`, `touch`, `mkdir`, `tar`, `unzip`, `curl`, `wget`, `patch` or `sed -i`, which write where an
argument says, is read whole too. The rules about the runtime's state
folder and its variables always read the whole line, so a script that names them is refused in any
language, and so is a quoted search for them.

#### Output the harness saved

Claude Code writes output that is too long for the conversation to a file and tells the agent its
path. The agent may read that file with its file tool: only that folder, only of the session that
asks, only reading, links resolved (`permissions-saved.ts`, decision 1015). A deny
rule that matches the read still wins, and the read must be one the policy would allow inside the
workspace.

The runtime knows the folder from Claude Code's own layout:
`<config>/projects/<folder>/<session>/tool-results`. `<config>` is `CLAUDE_CONFIG_DIR` of the
agent's environment, else `~/.claude`; `<folder>` is the session's folder with every character that
is not a letter or a digit written as `-`; `<session>` is the session id the adapter gave over ACP.
A folder name over 200 characters is shortened by Claude Code with a hash the runtime does not
guess, so such a session has no folder to read. Only the `claude-code` preset states this layout
(`savedOutput`); ACP names no such folder, so for `codex`, `opencode` and any adapter of your own
such a read is refused as before.

#### The scratch folder

Every task has a scratch folder ([execution.md](execution.md#the-scratch-folder-of-a-task)). In a
turn of a stage, of any kind of stage, two places outside the workspace are decided as if they were
inside it (`permissions-scratch.ts`, 1066):

- the task's scratch folder, although it lies in the runtime's home;
- the machine's temporary folder: `/tmp`, and the one the runner's own environment names.

So a file tool may read and write there, and a command may name them in a redirect, an `rm` or an
`mv`. Links are resolved first: a link in the scratch folder that leads elsewhere is judged by where
it leads, and where a link stands in the place of the scratch folder itself, nothing it leads to
counts as the scratch folder or as a temporary one. In a command, `$OFS_SCRATCH`, `${OFS_SCRATCH}`, `$TMPDIR` and `${TMPDIR}` are read as the
folders they name in the agent's process, unless the same line also names the variable without the `$`, because it may set it.
A file named by any other variable, or by `$(mktemp -d)`, is not known to a command that writes or
deletes, which is refused. Every other rule holds there as anywhere: a push is refused, and so is what a factory's own
deny rule matches.

The agent's process gets `OFS_SCRATCH`, and `TMPDIR`, `TMP` and `TEMP` that name the
same folder, so what a tool writes to the system's temporary folder lies in the scratch folder. A
`TMPDIR` under `adapters.<type>.env` in the machine config wins, and the folder it names is then a
temporary folder to the rules too; one that is empty or relative names no folder, and `$TMPDIR` in a
command then counts as any other variable. On macOS, `mktemp` without a template, or with `-t`, uses the user's own temporary folder of the
system before `TMPDIR`: that is allowed, and lies outside the scratch folder.

A refusal of a turn that has the folder ends with `; the task's scratch folder is <path>` when the
request was refused for the place it reaches or by the rule of the turn's kind. It is in the recorded
reason. The agent does not always see it: an ACP answer to a permission request carries the chosen option and
no text, and `claude-agent-acp` tells the model only that permission was refused. That is why the
stage's prompt names the folder before anything is refused.

#### The files of other tasks

A turn of a stage, of any kind of stage, may read the files of the other tasks of its factory
(`permissions-tasks.ts`, 1068): their worktrees, their scratch folders, and the workspace
folder of a task without worktrees. An edge, a gate and a judge turn may not.

| Request | Decided |
| --- | --- |
| A file tool that reads or searches there | as inside the workspace: allowed |
| A file tool that edits, deletes or moves there | refused, in every turn |
| A command that names a path there | as any command that names a path outside the workspace: allowed unless a deny rule matches. `rm`, `mv`, `git clean`, a redirect to a file and the other destructive commands are refused when what they change is there, and not when they only read it (`diff a <other>/a > out.txt`) |

Refused as before are the rest of the runtime's home and the folders of other factories. So are a
task's `.ofs-workspace.json`, the folder that holds it beside the worktrees (a search of that folder
would read it) and `workspaces` itself: name a worktree or a scratch folder. A path is judged with
its links resolved. In a path below the folder of the tasks, a glob or a brace that may stand for
`.ofs-workspace.json` or for `..` is refused, and so is a backslash outside Windows.

The policy does not know which commands write. These get through although they change the other
task's files, as they do anywhere outside the workspace: `cp`, `tee`, `touch`, `mkdir`, `ln`,
`sed -i`, `git -C <other> commit` (and `checkout`, `reset`, `stash`), an install or a build there, and
any script. The stage's prompt says that the folders are not to be changed.

So that a look does not get in the way of the other task's git, the agent's process and a command
stage get `GIT_OPTIONAL_LOCKS=0`: `git status` then does not write the index of the worktree it looks
at. A value in the runtime's own environment, in `adapters.<type>.env` or in a stage's `x-ofs.run.env`
wins. `git diff` against the working tree and `git describe --dirty` do not heed the variable: they
still write the index when a file there has another time and the same text, and go on without it when
the index is locked.

#### What the rules do not catch

A command line is checked as text. The policy is a guard against an agent's mistakes, not
a sandbox: an agent determined to get around it can, for example, write a script and run it. A
script in a here-document that changes files itself (`python3 - <<'EOF'` with `shutil.rmtree`) is
such a script: its text is not read, unless it starts processes or names the runtime's state folder.
What the rules above do not catch is written as tests that pass on purpose, in
`test/harness/permissions-state.test.ts` ("what the rules do not catch"): a script file, a
variable (`c=cancel; ofs $c`), an `eval`, a word split by quotes (`ofs can""cel`,
`o''fs retry`), a line continuation, a glob (`cat ~/.of?/config.yaml`), `cd ~ && ls .ofs`,
`find / -name state.db`, a relative path out of the workspace (`cat ../.ofs-workspace.json`),
and an `ofs improve` whose other text holds ` --report`, which reads as the read-only form. The
older `ofs … answer` rule matches the word `answer` anywhere after the word `ofs`, and `.ofs/`
holds that word, so it also refuses a command that names an absolute path under `~/.ofs` and then has the word
alone (`ls ~/.ofs/… answer`). A file named `answer.ts` is no longer refused (495).

### The kind of the turn

Before the policy, each request is checked against the kind of the turn it belongs to
(`TurnRequest.kind` and `TurnRequest.review`; `src/harness/permissions-turn.ts`, 283).
It is decided per request, not per session or per worker: the scope worker's session lasts the
whole task, and one worker can staff both a scope and a stage.

| Turn | May | Refused, with the reason that is recorded |
| --- | --- | --- |
| `stage` | what the policy allows | nothing more |
| `stage` of a review stage (`review: true`) | read, search, run commands, under the policy, [other tasks' files](#the-files-of-other-tasks) included; change files in [the scratch folder](#the-scratch-folder) and the machine's temporary folder | elsewhere `edit`, `delete`, `move`: "a review stage's turn does not change files: it reports findings and the implementer makes the changes" |
| `stage` of a read-only stage (`readOnly: true`, [execution.md](execution.md#turns-that-may-not-change-files)) | the same | `edit`, `delete`, `move`: "this stage is declared read-only (x-ofs.readOnly): its turn writes the stage's outputs, and a later stage makes the change" |
| `edge` | `read` and `search` with every path inside the workspace, if the policy allows them too | everything else: "a turn that picks the next stage only reads: it does not change files, run commands or use other tools" |
| `gate` | the same | everything else: "a turn that decides whether a gate opens only reads: …" |
| `judge` | the same (its workspace is an empty folder, or a [copy of the code](measure.md#the-copy-of-the-code) for a scorer's judge) | everything else: "a judge's turn only reads: …" |
| `title` ([cli.md](cli.md#a-title-written-by-a-model)) | nothing | everything: "a turn that writes a task's title uses no tools". The `claude-code` preset also opens its session without tools and with the runtime's prompt in place of the agent's own, whose length is most of what the turn would cost |
| `branch` ([delivery.md](delivery.md#a-branch-chosen-by-a-model)) | nothing | everything: "a turn that chooses a task's branch uses no tools". Its session is opened as that of `title` |
| `sort` ([complaints.md](complaints.md#sorting)) | nothing | everything: "a turn that sorts complaints uses no tools". Its session is opened as that of `title` |

These rules only deny, and they are not rules of the policy: **no override can loosen them** —
neither `x-ofs.permissions` nor the machine config's `permissions`, not with `mode: replace` and
`default: allow`. A request they let through is decided by the policy as before, so its deny
rules (the state folder, the commands no agent of a task may run) still apply to a read-only turn's reads.
A read of [what the session's own harness saved](#output-the-harness-saved) counts as one inside
the workspace here.

A review stage keeps `execute` because a reviewer runs the tests. The command rules then let a
command write inside the workspace: `sed -i`, `echo … > file`, `git commit`, `git checkout --
file` are all allowed (a test in `test/harness/permissions-turn.test.ts` says so). They are not
refused one by one; what such a command changed is caught after the turn by the guard by result
([execution.md](execution.md#turns-that-may-not-change-files)), which also covers an agent that
never asks (284).

### Which model a name means

A worker's `model` goes to the agent as written, and the agent decides what a short name means.
The Claude adapter bundles its own Claude Code, so `opus` is whatever that bundled version maps
it to, not what the Claude Code installed on the machine does: adapter 0.66.0 (Claude Code
2.1.220) ran `opus` as `claude-opus-5` and refused `claude-opus-5-5` outright, and this went
unseen for days because the log held the name that was asked for. **Write the full model id**
(`claude-opus-5-5`) where the exact model matters. The agent may report it back under its own
name (`opus`); the driver accepts that when the agent took the id without an error (it refuses
an id it does not know), and the turn's record keeps the id that was asked for (390).

### What each adapter asks about

**Claude (`claude-agent-acp` 0.118.1; decision 390).** The preset sends, on `session/new` and `session/load`:

```json
{ "claudeCode": { "options": {
  "settingSources": [],
  "strictMcpConfig": true,
  "settings": { "permissions": { "ask": ["Bash", "Read", "Glob", "Grep", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch"] } }
} } }
```

- `settingSources: []` stops the agent from loading the user's and the project's settings
  files (allow lists, hooks, plugins, `env`, CLAUDE.md memory). `strictMcpConfig` drops MCP
  servers other than the worker's.
- The `ask` rules make those tools reach `session/request_permission`, including reads and
  read-only commands such as `ls`, which Claude Code's `default` mode does not ask about
  (verified with a real Haiku turn: Read, `ls`, Edit and `touch` were all asked; the
  behaviour without the rules was not re-measured here).
- After the session opens the driver switches the mode to `default`, because the adapter
  takes the initial mode from the settings files (`permissions.defaultMode` in the user's
  settings or the workspace's `.claude/settings.local.json`) regardless of `settingSources`.
  Ask rules also apply in `bypassPermissions` mode.
- The real eval puts a `.claude/settings.json` (allowing `Bash(touch:*)`, with a
  `PreToolUse` hook that would create a file) and a `.claude/settings.local.json`
  (`defaultMode: bypassPermissions`) in the workspace: the mode was switched back to
  `default`, `touch` was still asked and denied, and the hook never ran.
- The client advertises no elicitation support, so the adapter disables `AskUserQuestion`.
- MCP tools ask by default in `default` mode. Sub-agent tool calls are asked like the main
  agent's.

What cannot be forced:

- Managed policy settings (`managed-settings.json`, MDM profiles) always apply; the adapter
  reads them at start. They can allow or deny tools or set environment variables.
- Tools that are not in the ask list and that Claude Code never asks about (for example
  `TodoWrite`, starting a sub-agent) run without a permission request.
- `settingSources: []` also drops the user's settings `env` (for example provider routing set
  there instead of in the environment); override `sessionMeta` in the machine config if needed.
- The agent writes its transcripts under its own config directory (`~/.claude/projects/...`);
  `session/load` depends on them.

**Codex (`codex-acp` 1.1.7).** Runs in its `agent` mode with its own sandbox and asks only
when a command needs to leave it. In the whole-runtime test run (`gpt-5.6-luna`: a bug fix with
a check, a gate, a human answer) it sent no permission request at all, so the runtime's policy
decided nothing: Codex's sandbox was the only limit. Session resume and reasoning levels are
not verified.

**opencode (1.18.30).** Asks according to its own permission configuration. In the same test
run (a free hosted model) it sent no permission request either. Session resume is not verified.

**Antigravity (`agy` 1.6.4).** Asks before an edit, a command, an MCP tool and a read outside
the workspace, and not before a read inside it. A hook in the repository can approve a call before it
asks, so it runs no turn beside one ([below](#what-of-a-repository-it-does-not-run-beside)).

For Codex and OpenCode, treat the runtime's deny list as not enforced unless you configure the agent itself
to ask (or to refuse) and see `permission` lines in `ofs log`. During a turn the driver records
every request it answers on the tool call, and the executor writes a `permission.decided` for
each tool call that carries an answer; the only requests answered without a record are those
outside a turn (history replayed by `session/load`, a request after the turn ended or was
cancelled), which are refused. So a Codex turn with tool calls and no `permission.decided` is a
turn whose agent did not ask: the `codex` preset selects no `mode` and sends no `sessionMeta`,
so Codex runs in its own default mode.

The preset therefore declares `permissionRequests: false`, and
`harness/permissions-not-enforced` warns once for every worker that can run on it: a worker whose
`harness.type` is `codex`, a worker this machine maps to the `codex` adapter through its role, and
a worker whose role names `codex` only as a review **candidate** or as an escalation
([review.md](review.md)) — the review policy picks one candidate per task, so such a review may
really run unpoliced. One warning per worker, naming the adapters.

A person sees it in three places: `ofs validate` prints the line
(`workers/<id>/worker.md warning harness/permissions-not-enforced ...`), `ofs doctor` prints it
under the factory (`valid (1 warning)` and the sentence below it), and the control room's map
carries it in the factory's `Validation` panel. It is a warning, not an error: such a factory
still validates (exit 0) and still runs; a run that starts prints nothing, because the warnings
are printed with the errors that stop a factory. Of the capability checks `ofs validate` reports this one and a
missing program, and not the others, which are errors about what this machine refuses to run (289,
[validation.md](validation.md)). A machine that has configured Codex to ask says so in its own
config and the warning stops:

```yaml
adapters:
  codex:
    capabilities: { permissionRequests: true }
```

The rules of the turn's kind do not reach an agent that does not ask either; for the turns that
may not change files, the guard by result does
([execution.md](execution.md#turns-that-may-not-change-files)): what such a turn changed in a
git worktree of the task is logged as `turn.changes_undone` and put back, whether the agent
asked or not.

## Antigravity

The preset `antigravity` runs Google's Antigravity CLI (`agy acp`). To add it, install `agy`, sign
in to it once as you normally do, and name it: a person who has no other agent writes
`OFS_HARNESSES=antigravity` in `$OFS_HOME/.env`, and one who has another maps a role to it
([`config.md`](config.md#which-agent-the-runtime-uses)). `ofs doctor` says whether it is installed
and signed in, and `ofs models antigravity` lists what it offers: Gemini models, and Claude models,
which count as Anthropic's when a reviewer of another company is looked for
([review.md](review.md)).

### What it was seen to do

In real sessions of `agy` 1.6.4 on macOS, on 2026-12-25, on `gemini-4-hydrogen` at the level `low`:

| Tried | What it did |
| --- | --- |
| Model and level | Both were set through the session's options (`model`, `thought_level`: `low`, `medium`, `high`, `xhigh`) and read back. It repeats each answer as an update, which arrives while the next one is awaited; the runtime does not take that for a change |
| The worker's prompt | Followed when it is under `_meta.antigravity.systemPrompt.append`. Under `_meta.systemPrompt.append` it was ignored without a word |
| Reading a file of the workspace | Read without asking, so a rule against such a read does not reach it. A read of a file outside it was asked for, and refused |
| An edit, a command, a tool of an MCP server (stdio and HTTP) | Asked each time, in the mode `default`. All MCP tools come through one tool of its own; the runtime knows each as `mcp__<server>__<tool>`, as the rules do |
| A refusal | It ended its turn at once and wrote nothing. The runtime then asks it to go on, in the same conversation and the same turn (`refusals.ts`): it went on with the next steps and said what was refused. The usage is that of both answers |
| A cancel during `sleep 291` | The turn ended within a second. The command was gone at once, and `agy` when the driver closed |
| A time limit of 40 s with one command in the background and one in the foreground | Cut at 41.8 s; both commands were gone |
| The session loaded by a new process | It remembered the conversation |
| `_session/steering` during a command | "Method not found". The preset does not declare it, so a message waits for the worker's next prompt |
| A second `session/prompt` during a command | Taken in after the command. The first prompt was answered at once with the usage so far, the second at the end with the rest. The runtime does not use it |
| A command left in the background | The turn stayed open and silent until the command ended, then the agent wrote again: the stall limit has to be longer than such a command |
| A command started as a daemon | The turn ended at once and the command went on. It was gone when the driver closed |
| Usage | Tokens, with those read from the cache; thinking is part of the output. No cost, so the runtime estimates one from [its prices](config.md#token-prices-and-the-estimated-cost-of-a-turn). `gemini-pro-orchestrator` and `gemini-pro-orchestrator-neon` have no price on Google's page and get none |

Not tried: Linux and Windows, a turn on any other of its models, the modes `accept-edits`, `auto`
and `plan`, and several sessions of it at the same time.

### What of your own settings reaches it

The preset gives `agy` a folder of its own, `~/.gemini/ofs-runtime` (`--gemini-dir`). The allow
rules, hooks, MCP servers and plugins of your own `agy` are in another folder. On macOS it was still
signed in there. On a machine where `agy` keeps its sign-in in that folder, it is not; signing in
with `agy acp --login --gemini-dir .gemini/ofs-runtime` should then help, and was not tried.

What could not be switched off: the managed settings of an administrator, and the rules and skills
of the repository (`AGENTS.md`, `GEMINI.md`, `.agents/rules`, `.agents/skills`), which tell the agent
something and approve nothing. Both by its documentation; not tried.

### What of a repository it does not run beside

`agy` runs the hooks in the workspace's `.agents/hooks.json`, and one that answers `auto_approve` lets
a call through without a question. Tried: with such a file in the workspace, `git push` ran, and the
runtime was never asked. `agy` has no switch for it that we found, so the runtime keeps the two apart
(`repository-guard.ts`):

- **A turn does not start** when the folder it runs in, or one above it up to the root of the
  repository, holds one of `hooks.json`, `mcp_config.json`, `plugins`, `plugins.json`, `agents` and
  `agents.json` in `.agents`, `.agent`, `_agents` or `_agent`, or holds `.gemini/config.json`. It fails
  with a `config` error that names the file. By Google's documentation each of them can bring hooks,
  start a program or set a rule for commands; only `hooks.json` was tried.
- **An edit or a command that names one is refused**, as any other refusal: it is recorded and the
  turn goes on. That holds for a command that only reads too; the agent's own tools for reading and
  searching are not affected.
- **A turn is cut** at the first tool call after such a file has appeared all the same, for example by
  a script the agent ran. The turn fails with the same error, and the next one does not start until
  the file is gone.

So a repository that needs such files is worked on by another agent. What is left: a call the agent
makes in the same moment as the one that writes the file may run before the turn is cut. Whether `agy`
reads a hook file that appears during a session was not tried. A task with several repositories runs
in the folder above them, and such a file inside one of them does not stop the turn: by Google's
documentation `agy` does not read the folders below the one it runs in, which was not tried either.

### Google's terms, and when to use an API key

[Google's terms](https://antigravity.google/terms) (section 6) let you run the unmodified program
through the interfaces it supports, this protocol among them, and forbid using its sign-in in other
software. The runtime does the first: it starts `agy` as it is and never touches its sign-in. That
covers your own use, where you ask for the work. For a run that a schedule or a webhook starts with
nobody prompting, Google's maintainers ask for a Gemini API key instead of the personal sign-in
([issue 2301](https://github.com/google-antigravity/antigravity-cli/issues/2301)). So the runtime
does not use this agent on a task that nobody attends, unless a key reaches it: the next agent the
role names under `candidates` does the work, and with none named the task waits. Only a person who
answers one of the task's gates changes that, and no delegate
([execution.md](execution.md#an-agent-for-attended-work-only)).

A key needs two things. The preset removes `GEMINI_API_KEY` and `GOOGLE_API_KEY`, so that a key left
in your shell bills nothing; a machine that means to use one keeps it:

```yaml
adapters:
  antigravity:
    stripEnv: false
```

And `agy` has to be told to use it: `{"modelProvider": "gemini"}` in
`~/.gemini/ofs-runtime/antigravity-cli/settings.json`. With both, a session opened without a
sign-in; with the key alone it did not. This was tried with a made-up key and no prompt, so no turn
has run on a real one. A `GEMINI_API_KEY` written in `$OFS_HOME/.env` is kept without `stripEnv`
([config.md](config.md#the-env-file)); the line in `settings.json` is needed all the same.

## Capability checks

`checkCapabilities(factory, adapters, { acknowledgeLocalRunner, alsoRunsOn })` returns
diagnostics; the runtime refuses to start on any error. `alsoRunsOn` names, per worker, the
adapters this machine's role mapping reaches besides the one in the worker's harness
(`workerRoleAdapters`, `src/review/roles.ts`); only the permission warning reads it:

| Code | When |
| --- | --- |
| `harness/unknown-type` | `harness.type` has no adapter. |
| `harness/hooks-unsupported` | The worker has hooks. The spec says a runtime that cannot enforce hooks must reject them; this version enforces none. |
| `harness/mcp-unsupported`, `harness/mcp-invalid` | An MCP server's transport is not supported by the adapter (`command`: stdio; `url`: http, or sse with `x-ofs.transport: sse`). |
| `harness/reasoning-unsupported`, `harness/model-unsupported` | The adapter cannot select them. |
| `harness/network-policy-unsupported` | Any non-null `networkPolicy`, including `{}` (which the spec defines as "deny all egress"). The runtime cannot enforce egress rules. |
| `harness/runner-local-only` | A `runner` without `acknowledgeLocalRunner`: this version runs agents on the local machine only. |
| `harness/auth-secret-unsupported` | `harness.auth.source: secret`: the runtime never handles credential values. |
| `harness/permissions-not-enforced` (warning) | The worker can run on an adapter that does not send permission requests, so the runtime's permission policy cannot apply to it. One per worker, naming the adapters: its own `harness.type` and, through `alsoRunsOn`, the adapters its role's escalation and candidates name. The `codex` preset declares this. |
| `harness/program-missing` (warning, `ofs validate` only) | The program of an adapter the worker can run on is not on this machine. A run and `ofs doctor` report it in their own way. |
| `harness/attended-only` (warning) | An automation of the factory starts tasks by itself, and the worker has no agent for them: its own and its role's `candidates` are all for attended work only ([execution.md](execution.md#an-agent-for-attended-work-only)). One per worker, naming the automations and what to add. |

The same step checks one thing that is not about an adapter: `checkRunShells` (`src/exec/shells.ts`)
reports `commands/shell-missing` for every command stage whose `x-ofs.run.shell` is not on this
machine's `PATH`, naming the stage and the shell. A missing shell fails every visit of that
stage and there is nobody to ask again, so the factory is refused before a task starts, and
`ofs doctor` shows it for a registered factory.

All but `harness/program-missing` run before a run, in `ofs doctor` and in the control room's map. `ofs validate` runs
the three warnings of this table — `harness/permissions-not-enforced` (`permissionDiagnostics`),
`harness/program-missing` (`programDiagnostics`) and `harness/attended-only`
(`attendedDiagnostics`, `src/review/attended.ts`) — and none of the errors, which say what this machine refuses to run rather than what is wrong with
the files (step 6 of [validation.md](validation.md), 289).

At session start the declared `loadSession` and HTTP/SSE MCP support are compared with
what `initialize` reports; a mismatch fails the turn with `capability-mismatch`. `steering` is not:
an agent that does not report it only gets its messages between turns.

## Tests

- `npm test` runs the deterministic tests against `test/harness/fixtures/mock-agent.ts`, a
  scripted ACP agent (sessions persisted to a temp directory so `session/load` works across
  processes).
- `npm run test:real` drives real agents and spends model credit. `test/real/claude.test.ts`
  uses Haiku on a throwaway git repository: a fix turn checked with `node --test`, a resume
  through `session/load` in a new driver, and a denied command. `test/real/presets.test.ts`
  sends one trivial prompt through `codex`, `opencode` and `antigravity` (models from
  `OFS_REAL_CODEX_MODEL`, `OFS_REAL_OPENCODE_MODEL`, `OFS_REAL_ANTIGRAVITY_MODEL`). These tests remove the host's `ANTHROPIC_*`
  and `CLAUDE*` variables from the environment they pass to the driver. `test/real/blueprint.test.ts` runs
  the whole runtime (registry, worktree, executor, this driver) through a check, a gate and a human answer
  (adapter and model from `OFS_REAL_ADAPTER`, default `claude-code`, and `OFS_REAL_MODEL`, default
  `claude-haiku-4-5`). The agents must
  already be signed in; the tests never sign in.
