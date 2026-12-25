# Why

Why this project exists, as the owner gave it. [`principles.md`](principles.md) says what the
project is trying to be; this page says what it is for. A feature that serves none of these
needs a reason of its own.

The owner adds to this page from time to time. Each entry says what he meant, in wording he
allowed to be improved, with the day he said it. "Where it shows" names the part of the project
that carries it today.

## Sovereignty

You choose the models, and no vendor holds your workflow. The harness is vendor agnostic: one
factory can mix models from several vendors, and moving from one vendor to another changes a
line of configuration, not the way you work.

*The owner, 2026-12-25.*

Where it shows: one driver for Claude Code, Codex and OpenCode over one protocol
([`harness.md`](harness.md)); workers name roles and the machine maps them to an agent and a
model ([`review.md`](review.md#roles)); a person signed in to any one agent can run a task from
the request to its end ([`CONTRIBUTING.md`](../CONTRIBUTING.md), "One signed-in agent is
enough").

## Analytics

The data the runtime produces is yours. Everything your factories have done is kept in one
place you own, so you can study your own record: what worked, what it cost, where the time
went, and which models and prompts did best on your kind of work.

*The owner, 2026-12-25.*

Where it shows: the event log is the record of every task, kept on your machine until you remove
it ([`events.md`](events.md), [`principles.md`](principles.md#observable)); the numbers, the
scorers and the benchmarks are read from it ([`measure.md`](measure.md)).

## Flexible structure

A factory is your workflow written down. It runs the same way every time, and you can change
it at the drop of a hat, or keep as many factories as you have kinds of work. What comes out
has a consistent flavour, because the same steps, checks and reviews made it.

*The owner, 2026-12-25.*

Where it shows: a factory is files in a folder: its blueprint, stages, workers, checks and gates
([`architecture.md`](architecture.md)); a machine holds as many factories as you register, and
one can be read from a branch ([`config.md`](config.md)).

## Provability

When you control the data and can see the whole process, you can prove what works. That is what
makes feedback loops possible: the factory proposes a change to itself, tries it, and shows from
its own record whether the change made it better.

*The owner, 2026-12-25. He called it another way of thinking about [Analytics](#analytics).*

Where it shows: every stage's turns, checks and answers are in the log
([`principles.md`](principles.md#observable)); proofs and the evidence sheet show that a change
does what was asked ([`proof.md`](proof.md)); scorers and benchmarks compare one version of a
factory with another ([`measure.md`](measure.md), [`benchmarks.md`](benchmarks.md)); proposals to
change the factory are made from repeated problems in the log ([`improve.md`](improve.md)).
