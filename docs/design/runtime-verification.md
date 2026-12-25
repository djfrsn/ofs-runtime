# Verifying the OFS execution protocol

**Proposed implementation plan. Section 1 is built; sections 2 to 6 are not.** The first question
was whether a delayed runner can
commit work after another runner takes over: section 1 has its tests. The rest covers the
durable execution protocol. Each section below describes a separately reviewable change
and the evidence needed to accept it. No new verification results are claimed here.

Use TLA+ to specify allowed transitions, TLC to explore finite configurations, and
Vitest to check the TypeScript executor against those transitions. Use fast-check to
generate and shrink additional scenarios. A successful model check covers the stated
model and bounds. A passing implementation test covers the executions it exercised.
A mathematical proof of the whole runtime is outside scope.

Following the [project principles](../principles.md), keep the models and tools in the
development environment. They add no production dependencies, task events, agent prompt
text or work to a running factory. Keep the existing [factory checks](../verification.md)
and real integration tests.

## 1. Establish a reference case for recovery

The [crash suite](../../test/exec/crash.test.ts) already interrupts a scripted workflow
after each step and around each agent call. Keep that baseline. Add a fixture with two
executor instances sharing a temporary SQLite database, a controlled clock and a fake
agent whose return the test can hold. Use separate store connections. Control ordering
with barriers so the test never depends on a sleep.

| Action | Required observation |
| --- | --- |
| A starts a turn at checkpoint 0 and stalls. | No result has committed. |
| The lease expires and B acquires it. | B owns the lease. A still has a pending result. |
| A returns before B commits. | A cannot advance the position or persist its result. |
| A person cancels while B is working, then B returns. | The task stays cancelled at checkpoint 0. |
| Close and reopen the store and resume. | No ordinary work restarts. Replay agrees with the stored task. |

Run variants where B commits before cancellation, where A returns before takeover,
and where the process dies instead of stalling. Expiry permits takeover. The
[commit transaction](../../src/exec/executor.ts) checks ownership, so expiry alone
must not be treated as evidence of a new owner. A dead runner cannot return.

**Acceptance.** Each ordering runs deterministically. Removing the ownership check
locally makes the stale return fail the test even without cancellation. Separately
remove the terminal status check and show that cancellation alone catches it.
Restore both guards. Keep the failing schedules as regression cases.

The schedules are in [`stale-runner.test.ts`](../../test/exec/stale-runner.test.ts), on the
fixture [`held-runners.ts`](../../test/exec/held-runners.ts).

## 2. Model the protocol and explore all bounded orderings

Add `verification/Runtime.tla`, a small TLC configuration and a README with a pinned
tool version, setup and reproduction commands. Start with one task, two distinct runner
identities, two checkpoints to advance through, one takeover and one crash followed by
restart. Represent time by whether takeover is eligible. Bound event history and runner
incarnations explicitly. Record every bound in the configuration.

Model acquisition, renewal, expiry, starting work, returning a result, committing,
cancelling, crashing and recovering as separate actions. Make the SQLite ownership
check, terminal check and checkpoint write one atomic transaction. Keep pending results
local to each runner. A crash discards those results and retains durable state.
Assume atomic SQLite transactions and a trusted log. Exercise storage failures separately
in integration tests.

Check these properties over every reachable state and transition.

- Only the owner immediately before a commit can advance the checkpoint. Each logical
  step commits at most once, even when an uncommitted turn runs again.
- Cancellation prevents later ordinary stage commits. Allow bookkeeping and eligible
  [finally steps](../../src/exec/finally-run.ts) after termination.
- Recovery starts at the last committed position. A failed or refused commit leaves
  the checkpoint and accepted outputs unchanged.

Track successful commits with their actor and prior owner so the checker can detect a
bad transition after ownership changes. Require witnesses for successful advancement,
takeover, rejected work, cancellation and recovery. Distinguish intended stops from
deadlocks. Check progress separately under explicit assumptions that a runner keeps
getting scheduled, crashes cease and outstanding work returns. A person may never
answer a gate.

**Acceptance.** TLC exhausts the small configuration with no unexplained deadlocks.
Publish the bounds, distinct state count and witnesses. Removing each guard in the
model produces a counterexample to the corresponding property. A search cut short
by a resource limit is inconclusive.

## 3. Generate implementation tests and compare every durable prefix

Build a Vitest harness under `test/exec/` using fast-check as a development dependency.
Generate small valid factories, scripted outcomes and schedules, including rejected
actions. Start with the reference fixture. Generate actions through runtime APIs so
the executor writes its own events. Reserve direct row edits for explicit fault tests.

After each committed transaction compare the task fields shared by
[projection](../../src/exec/projection.ts) and [replay](../../src/exec/rebuild.ts).
Include status, position, visits, gate answers, accepted outputs, retry deadline and
resolution where applicable. Never split an atomic event batch. Check lease ownership
separately. Preserve logical identities when normalizing generated IDs and timestamps.

**Acceptance.** A deliberately omitted projection update fails at the first divergent
prefix. Print the seed, shrink path, factory and minimized action sequence on failure.
A fresh process can replay the minimized case without relying on random generation.

## 4. Connect model traces to the executor

Define a versioned JSON trace with initial factory, actor, action, inputs and allowed
observations after each action. Map each model action to a harness operation and each
observable field to a model variable. Keep this mapping next to the model. Derive
expectations from the specification independently of the production reducers.

Export representative legal paths from the bounded state graph and turn TLC
counterexamples into executable schedules. For a faulty model, replay its inputs
against the corrected specification to obtain expectations. Include attempted actions
that should be refused. Compare the actual result with the set of permitted successors
when the model allows multiple outcomes. Fail on an unmapped action or observation.

**Acceptance.** Replay the schedules from section 1 through this adapter. Show that an
implementation with a missing ownership check fails against the unchanged model.
Save a minimal trace for each confirmed bug and add it to deterministic regression tests.

## 5. Extend coverage one contract at a time

For each row add a bounded configuration, a successful and a refused trace, and a
deliberate defect that the checks detect. Prefer separate small models. Also replay
cross-feature schedules such as cancellation during a retry wait and a crash after a
gate reopens.

| Contract | Cases and acceptance criteria |
| --- | --- |
| [Gates](../../src/exec/gate-check.ts) | Visit the same named gate twice. Only the answer for the current opening counts. A cache disagreement reopens the gate and invalidates the old answer. Exercise human and authorized delegate paths and refusal of an unauthorized delegate. |
| [Retries](../../src/exec/interventions.ts) and [visit limits](../../src/exec/visit-limit.ts) | Check the boundary on either side of each limit. Only a failed or cancelled task accepts manual retry, and a cancelled one gets no more attempts or visits by it. Distinguish an explicit extra visit from a restart. A waiting command cannot run early on ordinary resume. |
| [Delivery](../delivery.md) | Simulate remote success followed by a lost response or crash before local recording. Under a single writer and a consistent lookup, resume finds the existing open PR for the branch. Test ambiguous lookup failures separately and document what cannot be guaranteed. |
| [Blueprints](../validation.md) | Enumerate small graphs with forks, cycles and unreachable stages. Compare reachability with an independent graph traversal. Check rejection only where the documented validation rules require it. |

A repeated invocation can repeat an external effect. Keep checks for Git, shell and
hosting behavior in integration tests. Do not infer exactly-once external execution,
agent correctness or eventual human approval from a proof about checkpoints.

## 6. Keep the checks useful in CI

- Run fixed regression traces and a bounded deterministic generator sample in the
  existing suite. Keep the [local gate](../quality.md) offline after installation.
- Run the small TLC configuration in a separate PR job with a pinned toolchain.
  Measure cost and stability before making it required. Run wider bounds and rotating
  seeds on a schedule. Upload configurations, seeds, state counts and failing traces
  using synthetic data only.
- On failure, reproduce the shortest known trace, identify whether the contract,
  adapter or runtime is wrong, and land the correction with a regression case.
  Review changes to bounds and assumptions alongside the affected protocol change.
- Maintain a table linking each invariant to its model, bounds, implementation tests
  and latest result. Report unchecked behavior and incomplete runs explicitly.

The rollout is complete when each contract has reproducible evidence on both sides
of the model-to-runtime comparison and a contributor can replay a failure locally
without a live agent or hosting account.
