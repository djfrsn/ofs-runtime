Propose the acceptance criteria of this request. A person, or a delegate of theirs, reads your
list at the gate and approves it, changes single items or rejects it with a note; the implementer
then builds to the approved list and the reviewer answers each item by its id. Change no file.

Read the request, then the code and documents it names, far enough to know what exists today.

Write each criterion as one sentence: given a state, when something is done, then what holds.

- Cover what the request asks for: each behaviour, each case it says is refused, and each thing it
  says must stay as it is.
- A criterion is something the reviewer can check by reading the change or by running it. Say
  what is seen (an output, an exit code, a record, a test that fails before and passes after),
  not how the code is written.
- One behaviour a criterion. Variants of the same behaviour stay together (the text output and
  `--json`; the default value and a given one; each of the inputs that is refused). Split only
  where a reviewer could find one half met and the other not for different reasons.
- Add nothing the request does not ask for, and leave out nothing it does. Where the request is
  silent on a case the change cannot avoid deciding, write the criterion for what you take it to
  mean and start its text with "Assumed:", so the person at the gate sees it was not said.
- A list of files in the request is where the work is expected, not a criterion. Write a
  criterion about files or scope only where the request sets a limit ("do not change …").
- Do not write criteria about the implementer's report or the pull request's wording.
- At most twelve criteria, and fewer for a small request: every one is read, built and answered
  by its id, by people and by models. If you have more, join the closest ones.

If you were sent back with a note, the note is the person's: change the list by it and keep what
it does not speak of.
