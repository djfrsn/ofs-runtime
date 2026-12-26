# Security

The level of security this project needs, written as a threat model: what is protected, from
whom, how far, and what is left open on purpose. A change that adds a guard, removes one or
opens a new way in is designed and reviewed against this page, as a feature is against
[`principles.md`](principles.md). The mechanisms are described where they live
([`harness.md`](harness.md#permission-policy), [`ui.md`](ui.md#security-model),
[`delivery.md`](delivery.md), [`plugins.md`](plugins.md#credentials)); this page says what they
are for and where they stop.

It is a first version (the owner, 2026-12-24), and it is meant to be argued with. What is not
decided yet is at the end.

## The level, in short

**This is personal software.** One person runs it on their own computer, under their own
account, with agents they chose and signed in to themselves. The agents write the code, the
documents and the pages the person looks at.

So the runtime protects a person from three things:

1. **Their own agents' mistakes.** An agent is trusted to mean well and not to be careful. It
   may delete the wrong folder, push where it should not, or answer a question that was the
   person's to answer.
2. **Losing the say.** What a person decides (a gate, a cancel, a retry) is decided by that
   person or by a delegate they named, never by an agent of the task, and it is recorded.
3. **The network reaching in.** Nothing off this computer can read the control room or act
   through it.

And it does **not** try to protect against:

- **A determined attacker who already runs code as you on this computer.** They can read your
  files, your agent's sign-in and the runtime's home without the runtime's help.
- **Your own agents turned against you on purpose.** The permission rules read a command's
  text; a script gets past them. They are a guard against mistakes, not a sandbox.
- **A hostile file placed among a task's documents.** The pages a task shows are written by
  your agents or attached by you.

A guard is worth its cost when it stops one of the first three. A guard that stops none of them
and stops an agent's ordinary work is a defect (see [Rules for a change](#rules-for-a-change)).

## What is protected

| What | Why it matters | Held by |
| --- | --- | --- |
| The person's say | A factory is only safe to leave alone if nothing passes a gate without the person | A gate leaves only on an answer in the log; an agent of a task cannot answer, cancel, pause, stop, retry, reopen or write to a task ([`cli.md`](cli.md#who-can-answer-a-gate)) |
| The record | The log is what the person, a review and the numbers trust | Events are appended, never changed; `ofs verify` rebuilds a task from them and reports what they do not lead to |
| The target branch | What lands on main is what was checked | Pushing, merging and changing a pull request are the runtime's, denied to agents |
| Credentials | An agent's sign-in, a forge token, a plugin's key | No credential value reaches an agent, a check or a proof command; the tokens the runtime handles are held in memory and scrubbed from every text that could reach an event or a log |
| The computer outside the workspace | A task works in its own worktree | Commands that write, move or delete outside the workspace, and reads of the runtime's home, are denied |
| What the control room shows | It shows the log, the code and the cost | Loopback only, no other Host, no CORS, its own content policy; no answer names a folder of this machine |

The control room keeps the unsent text of its forms (a request, a message, a note) in the browser's
local storage until it is sent, emptied, or 30 days old (which is looked at when such a form is next
opened), and at most 50 such texts; nothing of it leaves the browser before the person sends it. A password field cannot be kept
this way, and no field for a credential is.

## Who is trusted, and how far

| Who or what | Trust | What follows |
| --- | --- | --- |
| The person at the computer | Full | No lock on their own machine: the operating system guards their session ([`design/direction.md`](design/direction.md)) |
| A delegate the person named | For the gates and commands its entry lists, nothing else | Every answer and command of a delegate is recorded under its name |
| An agent of a task | To mean well; not to be careful | The permission policy decides each request it sends and records why it refused; the say stays with the person |
| What an agent reads (a web page, an issue, a comment on a pull request) | None | It can mislead an agent. The answer is the same guard as for mistakes. A factory's automation decides whose items it takes: this repository's takes an issue only from one of its own members |
| A page or document an agent wrote | As the agent's output | It is shown in a frame that cannot reach the control room. Its scripts run. It is not treated as hostile |
| A plugin the person installed | As the person's own code | It runs as the person; it gets a credential only from a source the person named |
| The forge | For what it reports of its own state | Its checks are read, not believed past what they say; no credential of the forge reaches an agent |
| Another user or process on this computer | Not defended against | Any local process can read the page and, while it may act, act as whoever started it. `--read-only` on a shared machine |
| Anything on the network | None | It cannot connect: the control room listens on loopback, and a hosted one does not start without access control |

## By threat

"Defended" means a test holds it. "Guarded" means it stops the ordinary case and says where it
stops. "Open" means it is not defended, on purpose, and why.

| Threat | Level | What there is |
| --- | --- | --- |
| A website, or anyone on the network, reads or acts through the control room | Defended | Loopback only; any other Host is refused; no CORS header; acting needs the session's token and the page's own origin ([`ui.md`](ui.md#security-model)) |
| An agent answers its own gate, or cancels, pauses, stops, retries or writes to a task | Guarded | The command refuses an agent, and the permission policy denies the command line. Text-based: a script or a variable gets past the policy ([`harness.md`](harness.md#what-the-rules-do-not-catch)) |
| A change lands that a person should have seen | Guarded, in this repository's own factory | Its `ship` gate stays closed for some changes ([`delivery.md`](delivery.md#what-lands-without-an-answer)). See [below](#what-lands-unasked-in-this-repository) |
| What a task's command did counts as the person's | Guarded | It is recorded as the task's, by the `OFS_TASK_ID` the command is given, also on a page it starts with `ofs ui` ([`events.md`](events.md#who-caused-an-event)). A command that clears the variable, or that starts this repository's `keep.mjs`, which leaves it out ([`deploying.md`](deploying.md#setting-it-up)), is not told from the person |
| An agent pushes, merges or changes a pull request | Guarded | Denied by the policy; the runtime does these itself |
| An agent destroys something outside its workspace | Guarded | Each command of a line is judged by what it changes itself: the file of a redirect, and what is given to `rm`, `mv`, `chmod`, `dd`, `git clean` and the like. It is denied when that is outside the workspace, or when the line does not tell where it is and holds a path outside or a variable. What else the line reads or says does not count. The spellings are in the tests (`test/harness/permissions-targets.test.ts`). `cp`, `tee` and other programs that write where an argument says, and what a script does, are not held ([`harness.md`](harness.md#what-a-command-changes)) |
| A credential ends up in the log or in front of an agent | Defended for what the runtime handles | Held in memory, scrubbed from events and logs. A secret an agent writes in its reply or in a command line is in the log and on the page |
| A secret in what a tool gave back is kept on disk | Guarded | Values of secret variables, known forms of tokens and values behind a name such as `password` or `aws_secret_access_key` are replaced before a result is written, and the contents of files known as secret are not kept, also when a command prints them from their folder or through `--env-file`. The rest is in a file only the person's account reads, for 14 days unless the factory says otherwise, and never in a log, a complaint or a published event. A secret of another form and without such a name, in a picture, or in a file whose name says nothing, is kept ([`harness.md`](harness.md#what-came-back)) |
| The state store is written by hand, past a gate | Guarded | A gate leaves only on an answer in the log, and `ofs verify` reports rows the events do not lead to. An event appended by such a process is not detected |
| An agent's document reaches the control room from its frame | Defended | A sandboxed frame with no origin: no cookie, no storage, no way to the page above it; a browser test tries each way ([`ui.md`](ui.md)) |
| An agent's document sends what it holds to the network | Open | It can fetch nothing, but a script can still send packets over a peer connection, which no browser policy refuses. Accepted: the pages are the person's own agents' (the owner, 2026-12-24) |
| An agent that does not ask before a tool call (Codex and OpenCode in the test runs) | Open | Only that agent's own sandbox or settings limit it. Said in the README's known limits |
| A hook in the repository approves a call of Antigravity before it asks | Guarded | No turn of it starts beside such a file, a request to write one is refused, and a turn in which one appears is cut ([`harness.md`](harness.md#what-of-a-repository-it-does-not-run-beside)) |
| Malware, a hostile browser extension, another user with a shell | Open | Out of reach of a tool that runs as you |
| A hostile plugin | Open | A plugin is code the person chose to install |

### What lands unasked in this repository

Since 2026-12-26 this repository's factory lands a change without a person's answer when its review
approved it with nothing above a low note and it touches no guard (the owner's decision;
[`delivery.md`](delivery.md#what-lands-without-an-answer) has every fact). The runtime is unchanged, and so
is every other factory.

- **Unchanged: no agent answers a gate.** The person decided once, by the rule in the factory's file, which
  changes they are asked about. The gate is not answered for them: it does not open, and the log says so.
- **Unchanged: a task cannot widen the rule for itself.** The gate believes the script only while every file
  of `factory/` in the task's worktree is main's. The list of guards at the top of
  [`facts.mjs`](../factory/ship/facts.mjs) names the rule itself, the checks, and the code of permissions,
  secrets and answers. Every test file tagged `protection` or `data` is a guard too. This rule never lets a
  change of a guard land unasked. It knows no other: a file that is not on the list, or a test without such
  a tag, is no guard, whatever it does.
- **Unchanged, and wider than it sounds: the older exception.** A change of nothing but `src/ui`,
  `src/numbers`, `test/ui`, `test/browser`, `test/numbers` and `docs` lands unasked, as before, and the list
  of guards is not asked. That includes this document, tests tagged `protection` there, and the rules of
  the control room's server: which `Host` it takes and its headers (`src/ui/server/http.ts`), and that it
  listens on loopback only (`src/ui/server/loopback.ts`). The review and the landing's tests are what
  stands before a mistake there. Beside a change of any other file these two are guards.
- **Unchanged: the revert of a landing.** Exactly the revert that the stage `mend` decided on lands unasked, as
  before, also when it takes back a change of a guard outside `factory/`
  ([`delivery.md`](delivery.md#when-the-target-branch-is-red)).
- **Unchanged: what lands is what was checked.** The landing runs the whole gate as for an accepted
  change.
- **Loosened: a mistake that the implementer and the reviewer both miss** in code that is no guard now
  reaches main without a person's look, and from there the next release ([`releasing.md`](releasing.md)).
  That is accepted because such a change is small, can be reverted, and
  is on a list the person can read. The facts come from the log, from git and from the queue's history, never from
  a model's rating of risk; the verdict and the severity of a finding are the reviewer's word.
- **Loosened: a task the queue started** may land unasked too, since a queue entry is the person's word that
  the task may start. Not when an agent of a task wrote or last changed the entry: no task plans one that lands unasked.
- **Where it stops.** A process of the same user that writes events into the store by hand can make the
  facts hold, as it can already pass a gate (the row on the state store above). A task that a coding agent's
  session started outside any task counts as the person's: the log cannot tell which session it was.

## Rules for a change

1. **Name what the guard protects.** One of: an agent's mistake, the person's say, the network
   reaching in. A guard that protects none of them is not added.
2. **A guard is a rule somebody chose.** It has a reason that is recorded with each refusal, a
   test of what it refuses and a test of what it must not refuse. A guard that stops ordinary
   work nobody meant to stop is a defect and is fixed like one. (The rule against answering a
   gate once refused every command line that named a file with "answer" in it: 58 refusals in
   four days before it was seen.)
3. **Say where it stops.** A guard that reads text says that a script gets past it. Nothing is
   called a sandbox, a boundary or "no network" unless a test holds exactly that.
4. **Do not pay for a threat this page leaves open.** A click, a prompt or a refusal that only
   defends against a hostile file or a determined local attacker costs every ordinary use and
   buys nothing here.
5. **A stop ends where a person can decide.** What a guard refuses goes back to the agent with
   the reason, or to a gate; it does not end a task as failed by itself.
6. **A change that loosens what keeps people in control is high risk**: it is reviewed as such
   in this repository's own factory, and its decision row says what is still refused.

## When the shape changes

The level above is for one person on their own computer. Two other shapes are planned
([`design/direction.md`](design/direction.md)), and each moves a line:

- **A hosted instance, used by several people.** Other people's work and other people's
  browsers are now in reach. A sign-in and roles decide who may act; an access token alone names
  no person and acts for nobody. A document one person's agent wrote is opened by another
  person: what is left open above for documents is looked at again before that ships.
- **Work on other machines.** A machine that takes work runs whatever it is sent, so who may
  send it work is the first rule. A sign-in is placed on a machine by its owner and is never
  copied, read or sent by the runtime.

## Not decided yet

- Whether a task's document may load from the network (a library from a content network, a
  font). Today it can fetch nothing, so a page must hold everything it needs.
- Whether the level for a hosted instance is written here or in a page of its own when it is
  built.
- Whether the factory of a team needs a stricter level than this one by default, set by its
  blueprint, with this page as the floor.
