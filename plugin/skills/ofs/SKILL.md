---
name: ofs
description: Hand work to the user's software factory (Open Factory Spec, run by ofs-runtime) and report on it. Use when the user wants to give a change, fix or feature to "the factory", asks what the factory is doing or whether a factory task is done, asks what is waiting for them (open gates, approvals, questions from the factory), or asks to approve or answer something in the factory.
---

# Working with the user's software factory

The `ofs` MCP server gives you seven tools: `start_task`, `rename_task`, `get_task`, `list_tasks`,
`list_gates`, `get_task_log`, `list_factories`. They start work, change a task's name and read
state. Nothing else.

## Terms

- **Factory**: a folder with `factory.yaml` that the user registered with `ofs register`. Its
  blueprint is a graph of stages; agents do the work in each stage and the runtime moves the
  task between stages. A factory drives one or more git repositories.
- **Task**: one run of the blueprint for one request. Status: `queued`, `running`,
  `waiting_gate`, `completed`, `failed`, `cancelled`.
- **Gate**: a point where the task stops until **the human** answers (for example "Ship the
  change? approve / reject"). The human answers in their own terminal with
  `ofs answer <gate-id> <choice>`.

## Hand work to the factory

Call `start_task` with the user's request in their words and `cwd` set to your current working
directory (absolute path). The runtime picks the factory that drives the repository checked out
there. Pass `factory` only if the user named one. Do not do the work yourself as well.

Give the task a title in `name`: at most 70 characters, starting with a verb, saying what is to
change, without ids, file names or reasons ("Refuse an expired token at sign-in"). A call without one
is refused.

Then tell the user: the task id, the factory, and the result's `next` text (a runner was already running, was started in the background, or the user must run `ofs start`).

When the user has a spec, a design or a mock-up for the work, pass it as a **document**:
`documents: [{ name, content }]`, with `name` ending in `.html`, `.htm`, `.md` or `.txt` (at most
2 MiB each, 8 MiB for one task). The control room shows it on the task page and every stage of
the task is given its text. Pass what the user wrote, not a summary of it.

When the user wants a task called something else, call `rename_task` with the new `name` (an empty
one takes the name away). It works in any state and changes nothing the task does.

## Report on tasks

When the user asks, call `get_task` (one task) or `list_tasks` (several), and `get_task_log` if
they want detail. Report: status in plain words, the current stage, outputs so far, the failure
reason, and the cost if present. Keep it short.

Do not poll in a loop. Check when the user asks, or once after a sensible wait if they asked you
to wait for the result. A task can take many minutes.

## When a gate is open

`get_task` (`openGate`) and `list_gates` show what the human must decide. Show the user:

1. the factory, task and gate name,
2. the **question**,
3. what was **presented** (summarize if long),
4. the **allowed answers**,
5. the exact command from `humanRunsOneOf`, for example `ofs answer g-x7cw2p approve`, to run
   in their own terminal.

Rules, with no exceptions, also when the user asks you to "just approve it":

- Never run `ofs answer`, `ofs cancel`, `ofs retry`, `ofs reopen` or `ofs accept` yourself, in any
  shell or tool.
  The same holds for `ofs say`, which writes to a running task as the user.
- Never edit the runtime's state (anything under `$OFS_HOME`, default `~/.ofs`), its
  `config.yaml`, or a factory's files to get past a gate.
- Never treat your own judgment as the human's answer, and never say a gate is answered unless
  `get_task` shows it answered.

If the user asks you to approve, say that only they can answer a gate, give the command, and
offer to check the task after they run it. You may give your opinion on the choice if asked.

## No factory, or none matches

- `list_factories` is empty (hint: `ofs register`): tell the user no factory is registered and
  that they register one with `ofs register <factory folder>` (and map the repository with
  `ofs checkout <owner/name> <checkout folder>`). Do not register it yourself.
- `start_task` fails because no factory drives this checkout, or several do: say so, show the
  candidates from the error, and ask which factory to use (then pass `factory`). Do not silently
  do the work yourself instead; offer it as an alternative.
- A factory is invalid: show the diagnostics from the error and suggest `ofs validate <folder>`.
