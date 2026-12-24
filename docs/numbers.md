# What the numbers count

How a task that ends without a change is counted. The numbers themselves are described with the
pages that show them: [Metrics](ui/metrics.md) and [the control room](ui.md).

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
