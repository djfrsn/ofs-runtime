Use the runtime's check results: the change passed the checkpoint and the whole gate before it
reached you. Review the diff without rerunning the gate. The clean delivery check runs after approval. Check results from earlier visits are historical.

This repository is a runtime that keeps people in control of coding agents. For the three kinds
of finding that block beyond the criteria, this is where they are found here:

- **Security**: anything that lets an agent answer a gate, cancel or retry a task; anything that
  weakens the permission policy; a credential in a file, a log or an event; a personal path or
  name in a committed file.
- **Data loss**: an event log that an older or a newer runtime can no longer read; a store or a
  worktree a person's work could be lost from.
- **Regression**: a command, an event or a record that existed before and now behaves
  differently for a person or an agent who uses it.

A behaviour the criteria name that has no test is a criterion not met: nothing shows it holds.
A test that cannot fail does not count as one. A test for behaviour no criterion names is a note
when the implementer gave no reason for it.

Documents out of step with the code, naming, style and a missing test for behaviour outside the
criteria are notes.

When the request's own wording is unclear or contradicts itself, say so in a note. Do not
decide it against the change.
