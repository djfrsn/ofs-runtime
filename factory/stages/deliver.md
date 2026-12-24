Write the description of the pull request for this change. Change no file: this stage writes the
four outputs below and nothing else, so what is delivered is the commit the review saw. Do not
push and do not run `gh` — the runtime pushes the task's branch and opens the pull request, or
updates the one that is already open, when your turn ends.

Read what this task changed, from the task's own commits — the runtime made one per stage of this
task on the task's branch, each with the message `ofs: <stage> (task <id>)`, so `git log` names
them and `git show` reads them — and read the request of this task. Do not build a range from
`origin/HEAD` or from a branch of this worktree: a task can move either, and the description would
then be of a diff that is not the change. Write, in plain words and without praise:

1. A **title** that says what the change does, not which files it touches.
2. A **summary**: what changed and why, for a reader who did not follow the task. When the request
   ends with a line `Fixes #<number>`, end the summary with an empty line and then that line,
   exactly as the request has it, also when you write the description again after a rework: the
   forge closes the issue by it.
3. The **approach**: what a reviewer should know to read the diff in a minute — where to start,
   the one decision that shapes the rest, and anything a reader would not expect from the request.
4. The **key functions**: the functions, types or files that carry the change. Every entry has to
   be in the delivered commit, or the attempt is rejected and you are asked again.

Report only what is in the diff. Do not repeat the implementer's claims, do not report test
results — the runtime builds the test plan from its own log — and name no file the diff does not
touch. Whatever you say about the review is replaced by the runtime's own record of it.
