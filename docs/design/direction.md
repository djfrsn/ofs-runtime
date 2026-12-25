# Direction

Status: the owner's decisions of 2026-12-22, with what follows from them. A row or section
marked *proposed* is the author's design and not yet the owner's word. This document is the first one to read before
designing or building the control room, the plugin host or anything that serves more than one
person. Where an older design document disagrees with it
([`plugins.md`](plugins.md)), this one holds, and the
older one says so at its top. The table under
[Order of work](#order-of-work) says which parts are built.

It bears on every part of [`principles.md`](../principles.md); the sections name the ones they
lean on.

## Three shapes

| Shape | What it is | Status |
| --- | --- | --- |
| A runtime of one's own | Each developer runs their own runtime and factory on their own machine, against a repository the team shares. No server has to be running for it | Works today; the places where two runtimes can collide are listed below, and the first of them, two runtimes starting one item, has a claim a factory can turn on |
| A hosted instance | One runtime that is always on, on a server, with its control room reached remotely by the team. Its first use is a validation factory that gates pull requests | To be built |
| One factory shared by everybody | Every person's agents run in one factory, each in a sandbox elsewhere | Not planned. It must stay possible |

The team's work does not depend on the hosted instance. When it is down, each person's runtime
goes on; pull requests wait for validation if the forge is set to require its check, and the
instance reads what arrived when it is back.

### What keeps the third shape possible

*Proposed.*

- Every event records who did it: who started a task, who answered a gate.
- The control room reads only through its server's API, never a store.
- Agents are started through the adapter boundary, so an agent that runs elsewhere is one more
  adapter.

## Decisions

| Subject | Decision | Principle |
| --- | --- | --- |
| The record | The event log stays the source of truth for a task | Robust, Observable |
| What plugins see of it | A small published set of event types, each with a versioned shape. The runtime's other events stay private and may change. The set: a task was created, delivered, ended; a gate was answered. Built: [`published-events.md`](../published-events.md) | Small, Extensible |
| Plugin views | Described as data, from components the runtime registers, laid out freely ([`contributions.md`](contributions.md)). A new component is a pull request to the runtime. No plugin code runs in the page | Safe, Small |
| What a plugin's view may do | Show, in version 0. Actions are wanted and come as declared actions the host draws, checks and records, once a real plugin needs one | Safe, Extensible |
| When a plugin runs | In its own process, started on demand for events, due jobs and declared actions, and gone afterwards. A long-lived plugin is not built and stays possible | Optimized, Robust |
| A plugin that must stop a step | It provides a command, and the factory's files run it as a check. No hooks. A hook may be added beside this later, and one of the two retired | Small, Robust |
| Who may act in the control room | No PIN. On a person's own machine the page acts without a lock: the operating system guards the person's session. On a hosted instance a person signs in and a role decides | Safe |
| Roles on a hosted instance | Three roles: admin, user, read-only. *Proposed* split: read-only sees everything. User: also starts a task, answers a gate, cancels and retries. Admin: also changes settings, enables plugins and manages the list of people | Safe |
| Gates | Answered by a person or a declared delegate, as today; the answer records who gave it | Safe, Observable |
| The processes | *Proposed:* the runner and the control room's server become one process. Decided: the smallest footprint, and no server that must stay up on a person's machine. Tried as `ofs start --serve` in one process, then changed by the owner (2026-12-23): one command, one lock and one stop, but the server is a process of its own that the runner supervises, so that nothing in the server can end the runner; memory is not the constraint (777, [`ui.md`](../ui.md#one-command-and-a-hosted-one)) | Robust, over Optimized |
| Serving | On `127.0.0.1` by default. *Proposed:* a hosted mode binds to the network, requires sign-in and refuses to start without it. Built: the refusal, and the one place that asks every request who sent it, with an access token as its first answer. Sign-in and roles are not | Safe |

## Words

Decided with the above. Event names stored in a log (`task.created`) and field names of JSON
answers (`taskId`) do not change; a command or MCP tool that is renamed keeps its old name as an
alias.

| Thing | Word |
| --- | --- |
| One request going through a factory | task, also on the page |
| A task's friendly label | name (`--name`); `--ticket` holds a tracker's ticket |
| The role that writes the code | implementer (was `worker`) |
| The process that runs tasks | runner |
| What extends the runtime | plugin; the one in `plugin/` is the Claude Code integration |
| The picture of a factory's stages | Blueprint |
| The page of measures | Metrics |
| Scoring and benchmarks | Scorers, Benchmarks |
| The improvement loop | Self-improvement on the page, `ofs improve` in the terminal |
| The web app | control room; Dashboard is its first page |
| Open gates | `gates` as the command and the data; Inbox as the label a person reads |

## Several runtimes on one repository

Two runtimes must not pick up the same piece of work. Decided: the tracker or the forge is the
shared state, and no service of ours is required. *Proposed* mechanics:

- **The tracker or the forge's issue shows who has the work**: assignee, status, and a field
  naming the factory. It is where people look.
- **A branch push breaks a tie.** The task for one issue or ticket always uses one branch name,
  and the runtime pushes that branch before it starts. Creating a branch on a forge is atomic:
  the first push wins, and the runtime whose push was refused clears its claim and starts
  nothing.
- **Each runtime's configuration says which work it picks up** (a label, a project, "assigned
  to me"), so most collisions never arise.

"Where work comes from" is one interface in the runtime: the local poll is its first source,
the claim above the second. A hosted instance that hands out work under a lease would be a
third, added without changing how a task runs.

**Built** ([`execution.md`](../execution.md#work-sources-and-the-claim)), off unless a factory
turns it on: a work source is commands of the factory's files (list, claim), a poll claims an
item before it creates the task, an item another runtime holds is skipped with who holds it, and
a claimed task is on `ofs/<ticket>` on every machine. It differs from the mechanics above in
three places, each for the owner to confirm:

- **The branch is not pushed before the task starts.** Two runtimes that push the same commit
  are both accepted, so that push decides nothing. The branch guards at the delivery, where the
  commits differ: the second push is refused, never forced.
- **GitHub's issues API cannot refuse a claim that lost the race** (read in its documentation,
  not tried): assignees, labels and comments are all added whoever came first, and no write is
  conditional. The claim on issues is a comment decided by its order, which holds as long as
  every reader sees the earlier comment; the branch is the guard that does not depend on that.
  The forge's "Create a reference" can refuse, and is the stronger first guard if one is wanted
  ([`examples/claim-factory/README.md`](../../examples/claim-factory/README.md)).
- **A claim is a lease** (the owner, 2026-12-22: nobody holds an item forever by not answering).
  It stands 24 hours unless the factory says otherwise, its runtime renews it at every poll while
  the task has not ended, and after it ran out another runtime takes the item and records from
  whom. A holder that comes back finds its task cancelled, and a person decides about its work.
  The end of a task is told to the source, which releases the claim or writes the outcome back.

Not built: a claim under a named identity, and a hosted instance that hands out work under a
lease. Not run: two accounts on the scratch repository; the
steps are in the example's README.

## The validation factory

A factory's files, not a feature of the runtime: for each pull request into a team's
development branch it reviews the change against its acceptance criteria, uses the application
as a person would, checks security, and posts what it found, with steps to reproduce, on the
pull request. It is the first thing the hosted instance runs. *Proposed:* it is tried first on this
repository's own pull requests. How its agent is given a running copy of an application is not
designed yet.

## Order of work

*Proposed*; the owner has seen it as a page and not yet confirmed it.

| | Work | Depends on | State |
| --- | --- | --- | --- |
| 1 | The decided words in the command line, the MCP tools and the documents, with aliases; `--name`; one pass over the names of the `x-ofs` settings | | Built: the words, the aliases and `--name` |
| 2 | Who did it, on every event | 1 | Built ([`events.md`](../events.md)) |
| 3 | The proof (every library under the server's security rules), extended by: one command for the runner and the server; the hosted mode refusing to start without sign-in | | Done: [`proof-results.md`](proof-results.md), [`ui.md`](../ui.md#one-command-and-a-hosted-one) |
| 4 | Work sources as one interface, and the claim; then two accounts on a scratch repository | | Built ([above](#several-runtimes-on-one-repository)); two accounts were not run |
| 5 | Tokens and components to [`language.md`](language.md) and [`contributions.md`](contributions.md); then the shell; then the pages | 3 | Built ([`ui.md`](../ui.md)) |
| 6 | Sign-in and roles on the hosted mode | 3 | Not built |
| 7 | The validation factory | 6 | Not built |
| 8 | The plugin host, beside the pages | the published events | Built ([`plugins.md`](../plugins.md)) |

The roadmap patches 0.3-a (run to a checkpoint) and 0.3-b (answering gates in the control
room, without a PIN) are built, in `v0.3.0`.
