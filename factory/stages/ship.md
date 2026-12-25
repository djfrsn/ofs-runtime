Write a short note for the person who decides whether this change is merged. Change no file.

The work of this task is already a **pull request**: the runtime pushed the task's branch and
opened or updated it in the `deliver` stage. Its address is that stage's `pullRequest` output,
shown with the outputs above. Start the note with that address, on a line of its own, so the
person at the gate opens the right pull request; write no address of your own and do not run `gh`.
The note is checked against that address, and comes back to you when it starts with anything else or
has nothing after it.

Read what this task changed, from the task's own commits. The runtime made one commit per stage
of this task on the task's branch, each with the message `ofs: <stage> (task <id>)`, and
`git branch --show-current` prints that branch (`ofs/<id>`):

```sh
git log --format='%h %s' -20    # the task's commits are the newest ones, named after it
git show <commit>               # what one of them changed
git diff <the first one>~1 HEAD # the whole change, once you have found that commit
```

Do **not** build the range from `origin/HEAD` or from a branch of this worktree: a task can move
either, so a note written from them can describe a diff that is not the change. The `ship` gate
itself compares with the base the runtime's own log holds and reads no ref of the worktree. Say,
in plain words and without praise:

1. What the change does, in two or three sentences.
2. The files that matter most, and anything a reader would not expect from the request.
3. What is not covered: behaviour without a test, a document not updated, a follow-up the change
   needs.

When the outputs above hold a stage `land` whose `result` is `failed`, the runtime tried to
merge the pull request after an earlier answer and could not. Put its `reason` second in the
note, as it is, with the failed checks it names: the person decides between trying again and
a rework.

When the outputs above hold a stage `mended` whose `exit` is 2, the budget this task is to mend was
not measured with the change: say so in the note, with the reason in its `answer`.

When the outputs above hold a stage `early_result` with a `browser` whose `state` is `main` or `red`,
say so in the note, with its `reason`: `main` is a change of the page whose failed browser tests fail
on main too, and `red` is one that was sent back for them and came back unchanged. Say with it that
the landing does not run them. Leave out `missing`, browser tests without a result: the runtime
puts a sentence about it in front of your note.

Report only what you read in the diff. Do not repeat what the implementer claimed. Saying that
the change is merged is not yours to say: the runtime lands the pull request after the gate.
