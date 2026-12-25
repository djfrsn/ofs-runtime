# What the numbers count

How the numbers by place are counted, and a task that ends without a change. The other numbers are
described with the pages that show them: [Metrics](ui/metrics.md) and [the control room](ui.md).

## By place

[`ofs numbers`](cli.md#ofs-numbers---factory-f---since-time---json) gives the time, the cost and the
agent hours of a factory by the **place** the work ran at, the short name of a machine that each turn
and command has in the log ([events.md](events.md#where-a-turn-or-a-command-ran)). With one place
there is one row, equal to the total. No page shows it.

- **Agent hours** and **cost** are of the turns that returned, whatever became of their task, judge
  turns included: the turns the spend of **Metrics** counts, each with the same cost and time
  ([Agent hours](ui/metrics.md#agent-hours)).
- **Commands** are the checks, the commands of command stages, and the steps of `x-ofs.setup` and
  `x-ofs.finally`, each with the `durationMs` of its event. A check that was not run again because it
  had passed on the same commit is not counted.
- **Time** is the two together. A command an agent runs is part of its turn and is not counted apart.
- A turn or a command counts by the time it returned; one that never returned is in no number.

## A task that had nothing to deliver

A task whose work was on the target branch already ends as **completed**, without a pull request
([delivery.md](delivery.md#nothing-to-deliver)).

- It counts as a completed task, and as **done autonomously** when nobody gave it a hand, by the same
  rule as every other task (`isClean` in `src/numbers/hands.ts`). It is in the finished tasks, the
  time to completion and the cost of the completed tasks on **Metrics**.
- It has no pull request, so no number of pull requests holds it (they are read from
  `deliver.pull_request`).
- It is no landing: a task counts as merged only when a stage ended with `result: merged`. So it is
  not in the merged pull requests of the tabs Spend and Efficiency, nor in what one of them cost,
  while what its agents cost is in the spend of the factory.
- A task whose pull request **somebody else merged** before it delivered again has a pull request, and
  that merge is recorded as an act from outside: it needed a hand
  ([delivery.md](delivery.md#what-the-runtime-notices)).

Where one task ended this way is said on its page and by `ofs show`: "nothing to change; the work is
on main as" and the commit. The log has it as the event `deliver.nothing` ([events.md](events.md)).
