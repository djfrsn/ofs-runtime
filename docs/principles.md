# Principles

What this project is trying to be, in three parts: what it is, how it behaves, and who it is
for. A new feature is designed and reviewed against them, and a change that gives one up says so
and says why, in [`decisions.md`](decisions.md).

The project is a runtime for the software development lifecycle. That lifecycle differs from
person to person and from team to team, and it is changing: how software is built with agents is
being worked out now, and what is right this year may not be next year. Most of what follows
comes from those two facts.

## 1. What it is: a small core that others build on

### Small

The core holds what the Open Factory Spec means: stages, edges, checks, gates, events, and the
durable execution of a task. It holds nothing else.

Small is a property of the whole project, not only of the core. A small thing is easier to
understand, to change and to move quickly. That does not forbid complexity: a module may do a
hard thing, as long as the interface it shows is small and general and the hard part stays
inside. A feature that needs a wide interface has not found its abstraction yet.

The core is small so that it can follow the spec. A later version of the spec may break with
this one; the runtime is built so that moving to it is as easy as it can be made, and what was
built around the core keeps working where the spec allows. It is also how the project takes up a
new idea about software factories or agentic engineering, wherever it comes from, without being
rebuilt: the idea arrives as something built on the core, and the core changes only when the
spec's meaning does.

Ask of a change: does this belong to what the spec means, or is it built on it? Could it be
smaller?

### Generalizable

Nothing in the runtime is fitted to how its own authors work. The runtime knows stages, checks,
gates, edges and events. It does not know this repository's test command, its review rules, its
ticket scheme or its models.

This repository's own factory ([`factory/`](../factory), [`dogfood.md`](dogfood.md)) is one user
of the runtime among others. What it needs is written there, not in `src/`.

Ask of a change: would a team with another language, another forge or another way of reviewing
want this exactly as it is? If not, it belongs in a factory's own files, or behind a setting that
is off unless a factory asks for it.

### Extensible

What one team needs and another does not is added from outside the core: a shared component, a
stage's prompt, a check command, a setting of `x-ofs`, a plugin
([`plugins.md`](plugins.md), its first part built). A need of ours that the existing extension
points cannot carry is a reason to add an extension point, not to put the feature in the core.

The project builds its own larger features through the same extension points other people have,
so those points are proven by real use. There are few of them, and each is general; a feature
that could only be built inside the runtime shows where one is missing.

## 2. How it behaves

### Safe

Agents get the freedom the factory's files give them, and no more. The runtime never lets an
agent act outside that by default, and it never widens it by itself.

- What an agent may do is declared: its permissions, its environment, the folders it works in.
  What is not declared is refused.
- A step the factory takes that is hard or impossible to reverse waits for a person by default:
  what leaves the machine or cannot be taken back, such as a push, a merge or a release. This is
  about the steps a factory declares, between an agent's turns. A factory may say otherwise.
- A gate is answered by a person, or by a delegate a person declared
  ([`CONTRIBUTING.md`](../CONTRIBUTING.md)).
- A user may give agents more, up to running with permissions bypassed. The runtime does not
  refuse that. It asks that it is written down in the factory's own files or the machine's
  config, in words that cannot be read as anything else, and it records that it was in force.

The aim is a working environment that stays safe with many agents running at once, with the
limits set by the user and enforced by the runtime.

Ask of a change: what can an agent now do that it could not before, and where did a person say
so?

### Robust

The runtime expects the worst case: a process killed in the middle of a step, a machine that
restarts, an agent that never answers, a check that hangs, a remote that is unreachable, a file
that is half written. Each step is durable, a task goes on from the last step it finished, and
what cannot be recovered fails with a sentence that says what happened and what a person can do.

Ask of a change: what happens when this stops halfway, and what happens when it runs twice?

### Observable

What the factory is doing, and what it did, can be read from the data it emits: the event log,
the records the CLI and the MCP server return, the control room. Nobody should have to read the
runtime's code, or an agent's private transcript, to learn the state of a task or how it got
there.

The factory's health can be judged at any time from that data: how long tasks take and where the
time goes, how often checks fail, how many review rounds a change needs, what it costs. The
targets those numbers are held to are the user's to define.

The runtime measures its own speed on the machine it runs on, keeps what it measured, and
reports against its own recent history: what is slower than it was, and what stands out from
the rest.

Ask of a change: what does it record, and can a person see from the record alone that it worked?

### Reactive

When something changes, everything that shows it changes with it, without being asked. An open
page shows a gate the moment it opens. A command that waits ends when what it waits for happens.
A plugin hears of an event as it is committed.

The event log makes this possible: every change is an event, so anything can follow the log
instead of asking again and again. A feature that makes a person reload, or a program poll, to
see what the runtime already knows is not finished.

### Optimized

Fast, and sparing with what it uses.

A developer's time is the most expensive thing near this tool, and an agent's time and tokens
are paid for. The runtime stays out of the way: it adds as little time as it can between one
step of a task and the next, and it keeps agents inside the limits the factory sets without
making them wait for it.

What the runtime sends to an agent is what the agent must have for its step, and no more. Every
token of a prompt, a document or a record handed to an agent is the user's budget being spent.

The runtime is as light on the machine as it is on time: processor, memory and disk. It takes
what running a robust and observable factory needs and no more, so the machine's capacity goes
to the agents and their checks.

What it writes to disk is of one of two kinds, and a feature that writes says which:

- **The record** is kept until a person removes it: what happened in a task, and whatever is
  needed to judge how the factory and its agents performed. It has no expiry by default. It has
  a known size and a command that removes it.
- **Working data** can be made again or is no longer needed once a task has ended: worktrees,
  caches, installs, temporary files. It has a default lifetime and is cleaned without being asked.

All of it is measured, not assumed. The runtime's own share of a task's time and the tokens of each
turn are recorded and shown, and a change that makes a common path slower or a prompt larger
says by how much.

Ask of a change: what does this add to the time of a task, a command or a page, to what an agent
is sent, and to the memory and disk the runtime holds? Was it measured? If it writes to disk: is
that record or working data, and what removes it?

## 3. Who it is for, and how work is done

### Built for developers and for agents

This is a developer's tool first, and a developer rarely uses it alone: a coding agent works
beside them. Both are users the tool is designed for.

For a developer: setup is short. A command says what it did. An error names what is wrong and the
next step. Defaults are safe and need no configuration to be useful. One signed-in agent is enough: a person who is signed in to any one supported agent, and to nothing else, can set up a factory and take a task from the request to its end with the defaults. Every other agent, key, forge sign-in or network service is used only where a factory or the machine names it, and its absence is never why a default run fails. Documents are current, and
a new command or setting is documented in the change that adds it.

For an agent: the CLI and the MCP server are doors of the same rank as the control room, not
additions to it. What a person can read, an agent can read, as structured data with stable
names. What an agent may do, it can do without scraping text meant for people. A refusal tells an
agent what it may do instead.

One thing stays with people: answering a gate (see "Safe").

### Scoped work

A task is done when what was asked for works, not when nothing more can be said about it.
What was asked for is stated before the work starts, as behaviour a person can check. Tests cover
the behaviour that matters; an implementer who adds more has a reason it can state. A review
judges the change against what was asked, and against security and regressions. It is not an
open search for anything that could be better.
