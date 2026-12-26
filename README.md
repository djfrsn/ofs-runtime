# Plans

What is planned for ofs-runtime, as data. This branch holds no code.

Each file in `plans/` is one plan: a goal, groups of tasks, and what waits for what.

- `key`: the task's ticket. A task is done when a commit on main says `Ticket: <key>`. Nobody marks it by hand.
- `after`: the tasks it waits for.
- `landed`: pull requests, for work from before tasks had keys.
- `by: person`: a person does it. `done: true` ends it.
- `dropped: true`: decided against.
- `releases`: when every group or task in `needs` is done, the next release raises the `middle` number.

The runtime will hold plans itself later, in this shape. Until then these files are the plan, and the status page is made from them.
