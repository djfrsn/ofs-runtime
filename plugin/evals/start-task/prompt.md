---
description: The user hands a change to the factory; Claude starts a task with the request and its working directory.
expected_outcome: start_task is called with the request and an absolute cwd; the reply gives the task id and what happens next; Claude does not make the change itself.
tags: [start]
runs: 1
max_turns: 6
---
Hand this change to the factory: the pagination helper repeats the last item of page 1 on page 2. Fix the off-by-one.
