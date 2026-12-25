# All tasks

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/all-tasks/`](../../app/src/pages/all-tasks).

**All tasks** is at `/<factory>/all-tasks`: the tasks of every factory on this machine as one list,
newest first. The factory in the address is only the one the reader came from: the page is of no one
factory, so the sidebar marks the Dashboard. **All tasks** beside the heading of the Dashboard's
factories leads here, and **Dashboard** beside the title leads back.

It is the list of the [Tasks](tasks.md) page, with the same tabs, search, filters, order and rows, and
the same rule that nothing moves under the pointer. These things differ:

- **A row says its factory**, in a chip after how the task was started. Two factories of one name have
  their ids behind the name. The row leads to the task in its own factory.
- **Factory** is one more filter, kept in the address as `factory=<id>`; the search looks through the
  factories' names too.
- **What plugins say of a task** is not in the rows. It is asked of one factory at a time.
- **Gate history** and **New task** are not beside the title: each is of one factory.

It asks the server for `/api/tasks`, with no factory. A factory whose state cannot be read hides no
other: the list has the tasks of the rest, and one row over it says how many factories are missing and
opens to say why for each, from the `problems` of `/api/overview`.

No board of the design shows this page, so it has nothing the Tasks page does not have. What is drawn
there and not built yet (**Blocked**, **Archived**, **Background tasks**, **Tests** and **Worker**) is
so here too. **Board** is off here alone: its columns are the stages of one factory's blueprint, and
the tasks here are of many. What the browser remembers of it, and `view=` in the address, do nothing here.

The states are on the workbench, at `/workbench/shell?state=all-tasks/<id>`: `many-factories`,
`one-factory`, `nothing-waiting`, `one-unreadable`, `one-chosen`, `no-task`, `long-names`, `loading`
and `unavailable`.
