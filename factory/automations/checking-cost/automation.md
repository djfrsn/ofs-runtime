---
displayName: What checking a change costs
# Once a week `ofs start` measures what checking a change took on the forge, and starts one task to
# make it cheaper when it has become clearly dearer than after the last improvement
# (docs/quality.md, "What checking costs"). `enabled: false` turns it off.
enabled: true
triggers:
  # Mondays at 07:00, read in UTC. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 7 * * 1"
x-ofs:
  loop: self-improvement
  poll:
    # --over: how many percent over the week of the last improvement start a task.
    # --since: the day that counts as the last improvement until a task of this loop has landed. A
    # later day here also has the loop go on after a task that saved too little.
    # Needs `gh` signed in on this machine; without it the poll fails and says so.
    run: node checking/cost.mjs --loop --over 25 --since 2026-12-25
    timeoutSeconds: 900
    maxItems: 1
    maxOpen: 1
---
Checking a change has become clearly dearer than it was after the last improvement. Make it cheaper.
