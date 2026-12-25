# What was removed

One row for each thing taken out of the runtime from 2026-12-25 on, so that it can be found and
brought back. Each removal is a commit of its own where it can be, and a revert of that commit
brings it back alone. The rows below are the exception: they are parts of one mechanism, taken out
by the change that replaced it, and they landed as one commit. Reverting it brings all of them back
and takes away tasks that run on their own files.

A commit cannot name itself, so the column gives a command that prints it.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| The stop of a task whose factory's files changed (`checkFactoryDigest`, `FactoryChangedError`, the hold `factory-changed`, the event `factory.changed`) | 2026-12-25 | `git log --diff-filter=D --oneline -- src/exec/closing.ts` | Revert the commit. By hand: compare the digest of the files with the task's before a run, in `Executor.run` |
| The walk that asked whether only closing work was left (`src/exec/closing.ts`) and the event `factory.continued` | 2026-12-25 | the same | Revert the commit; it has a use only together with the stop above |
| The second executor, built from the copy for closing work under changed files | 2026-12-25 | the same | Revert the commit. Every executor is now built from the copy |
| The refusal of a kept build that was older than the files (`StaleBuildError`) and the second read of the files before a run | 2026-12-25 | the same | Revert the commit |
| `finally.not_run`, written when an end's steps could not be run under changed files | 2026-12-25 | the same | Revert the commit. The event is still read |
| Recording a digest late for a task from before 0.2.3 (`factory.digest_recorded`) | 2026-12-25 | the same | Revert the commit. Such a task, when unfinished, is now refused, with a message that tells a person to cancel it and run the request again |
