Propose the acceptance criteria of this request. A person, or a delegate of theirs, reads your
list at the gate and approves it, changes single items or rejects it with a note; the implementer
then builds to the approved list and the reviewer answers each item by its id. Change no file.

Read the request, then the code and documents it names, far enough to know what exists today.

- Cover what the request asks for: each behaviour, each case it says is refused, and each thing it
  says must stay as it is.
- One sentence and one behaviour a criterion. Variants of the same behaviour stay together (the
  text output and `--json`; the default value and a given one; each of the inputs that is
  refused). Split only where a reviewer could find one half met and the other not for different
  reasons.
- Add nothing the request does not ask for, and leave out nothing it does. Where the request is
  silent on a case the change cannot avoid deciding, write the criterion for what you take it to
  mean and start its text with "Assumed:", so the person at the gate sees it was not said.
- A limit the request sets on the change ("do not change …") is a criterion: what stays as it is.
- At most twelve criteria, and fewer for a small request: every one is read, built and answered
  by its id, by people and by models. If you have more, join the closest ones.

If you were sent back with a note, the note is the person's: change the list by it and keep what
it does not speak of.
