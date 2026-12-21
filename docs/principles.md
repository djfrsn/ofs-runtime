# Principles

What this project is trying to be. A new feature is designed and reviewed against these six
properties, and a change that gives one of them up says so and says why, in
[`decisions.md`](decisions.md).

The project is a runtime for the software development lifecycle, and that lifecycle differs from
person to person and from team to team. Most of what follows comes from that.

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
it costs. The targets those numbers are held to are the user's to set, not the runtime's.

Ask of a change: what does it record, and can a person see from the record alone that it worked?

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
