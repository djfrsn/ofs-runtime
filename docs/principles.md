# Principles

What this project is trying to be. A new feature is designed and reviewed against these ten
properties, and a change that gives one of them up says so and says why, in
[`decisions.md`](decisions.md).

The project is a runtime for the software development lifecycle, and that lifecycle differs from
person to person and from team to team. It also changes: how software is built with agents is
being worked out now, and what is right this year may not be next year. Most of what follows
comes from those two facts.

## A platform with a small core

The core is small and holds what the Open Factory Spec means: stages, edges, checks, gates,
events, and the durable execution of a task. Everything else is built around that core, through
the same doors other people have (see "Extensible").

The core is small so that it can follow the spec. A later version of the spec may break with
this one; the runtime is built so that moving to it is as easy as it can be made, and what was
built around the core keeps working where the spec allows. It is also what lets the project take
up a new idea about software factories or agentic engineering, wherever it comes from, without
being rebuilt: the idea arrives as something built on the core, and the core changes only when
the spec's meaning does.

Ask of a change: does this belong to what the spec means, or is it built on it?

## Generalizable

Nothing in the runtime is fitted to how its own authors work. The runtime knows stages, checks,
gates, edges and events. It does not know this repository's test command, its review rules, its
ticket scheme or its models.

Ask of a change: would a team with another language, another forge or another way of reviewing
want this exactly as it is? If not, it is not a feature of the runtime. It belongs in a factory's
own files, or behind a setting that is off unless a factory asks for it.

This repository's own factory ([`factory/`](../factory), [`dogfood.md`](dogfood.md)) is one user
of the runtime among others. What it needs is written there, not in `src/`.

## Extensible

What one team needs and another does not is added from outside the runtime: a shared component,
a stage's prompt, a check command, a setting of `x-ofs`, a plugin. A need of ours that the
existing extension points cannot carry is a reason to add an extension point, not to put the
feature in the core.

The direction is to build the project's own larger features through the same extension points
other people have, so those points are proven by real use. A feature that could only be built
inside the runtime shows where the next extension point is missing.

## Safe

Agents get the freedom the factory's files give them, and no more. The runtime never lets an
agent act outside that by default, and it never widens it by itself.

- What an agent may do is declared: its permissions, its environment, the folders it works in.
  What is not declared is refused.
- Anything destructive or hard to undo waits for a person by default: a stage, an edge or a
  command that deletes, publishes, pushes or spends.
- A gate is answered by a person, or by a delegate a person declared
  ([`CONTRIBUTING.md`](../CONTRIBUTING.md)).
- A user may give agents more, up to running with permissions bypassed. The runtime does not
  refuse that. It asks that it is written down in the factory's own files or the machine's
  config, in words that cannot be read as anything else, and it records that it was in force.

The aim is a working environment that stays safe with many agents running at once, with the
limits set by the user and enforced by the runtime.

Ask of a change: what can an agent now do that it could not before, and where did a person say
so?

## Robust

The runtime expects the worst case: a process killed in the middle of a step, a machine that
restarts, an agent that never answers, a check that hangs, a remote that is unreachable, a file
that is half written. Each step is durable, a task goes on from the last step it finished, and
what cannot be recovered fails with a sentence that says what happened and what a person can do.

Ask of a change: what happens when this stops halfway, and what happens when it runs twice?

## Verifiable and observable

What the factory is doing, and what it did, can be read from the data it emits: the event log,
the records the CLI and the MCP server return, the control room. Nobody should have to read the
runtime's code, or an agent's private transcript, to learn the state of a task or how it got
there.

That also means the factory's health can be judged at any time from that data: how long tasks
take and where the time goes, how often checks fail, how many review rounds a change needs, what
it costs. The targets a factory's numbers are held to are the user's to set, not the runtime's.
The runtime's own parts have budgets of their own, with defaults, so that it can say when one of
them has become slow.

Ask of a change: what does it record, and can a person see from the record alone that it worked?

## Reactive

When something changes, everything that shows it changes with it, without being asked. An open
page shows a gate the moment it opens. A command that waits ends when what it waits for happens.
A plugin hears of an event as it is committed.

The event log makes this possible: every change is an event, so anything can follow the log
instead of asking again and again. A feature that makes a person reload, or a program poll, to
see what the runtime already knows is not finished.

## Fast

A developer's time is the most expensive thing near this tool, and an agent's time is paid for
by the minute. The runtime stays out of the way: it adds as little time as it can between one
step of a task and the next, and it keeps agents inside the limits the factory sets without
making them wait for it.

Speed is measured, not assumed. The runtime's own share of a task's time is recorded and shown
([`cli.md`](cli.md), `ofs show --times`), and a change that makes a common path slower says by
how much.

Ask of a change: what does this add to the time of a task, a command or a page, and was it
measured?

## Built for developers and for agents

This is a developer's tool first, and a developer rarely uses it alone: a coding agent works
beside them. Both are users the tool is designed for.

For a developer: setup is short. A command says what it did. An error names what is wrong and the
next step. Defaults are safe and need no configuration to be useful. Documents are current, and
a new command or setting is documented in the change that adds it.

For an agent: the CLI and the MCP server are doors of the same rank as the control room, not
additions to it. What a person can read, an agent can read, as structured data with stable
names. What an agent may do, it can do without scraping text meant for people. A refusal tells an
agent what it may do instead.

One thing stays with people: a gate is answered by a person, or by a delegate a person declared
([`CONTRIBUTING.md`](../CONTRIBUTING.md)). Agents are first-class users of everything else.

## Scoped work

A task is done when what was asked for works, not when nothing more can be said about it.
What was asked for is stated before the work starts, as behaviour a person can check. Tests cover
the behaviour that matters; an implementer who adds more has a reason it can state. A review
judges the change against what was asked, and against security and regressions. It is not an
open search for anything that could be better.
