# Why

Why this project exists, in the owner's words. [`principles.md`](principles.md) says what the
project is trying to be; this page says what it is for. A feature that serves none of these
needs a reason of its own.

The owner adds to this page from time to time. Each entry keeps what was said and the day it
was said; "Where it shows" names the part of the project that carries it today, and is not the
owner's wording.

## Sovereignty

You can mix models and move between vendors easily, because the harness is vendor agnostic.

*The owner, 2026-12-25.*

Where it shows: one driver for Claude Code, Codex and OpenCode over one protocol
([`harness.md`](harness.md)); workers name roles and the machine maps them to an agent and a
model ([`review.md`](review.md#roles)); a person signed in to any one agent can run a task from
the request to its end ([`CONTRIBUTING.md`](../CONTRIBUTING.md), "One signed-in agent is
enough").

## Analytics

By owning the data the runtime produces, you can analyze your priors from one central source.

*The owner, 2026-12-25.*

Where it shows: the event log is the record of every task, kept on your machine until you remove
it ([`events.md`](events.md), [`principles.md`](principles.md#observable)); the numbers, the
scorers and the benchmarks are read from it ([`measure.md`](measure.md)).

## Flexible structure

The factory is highly repeatable and stays flexible. You encode your workflow, change it at the
drop of a hat, or keep many of them. That gives your outputs a consistent flavour.

*The owner, 2026-12-25.*

Where it shows: a factory is files in a folder: its blueprint, stages, workers, checks and gates
([`architecture.md`](architecture.md)); a machine holds as many factories as you register, and
one can be read from a branch ([`config.md`](config.md)).
