---
displayName: The target branch is red
# Off. `enabled: true` here turns the watch on: from then on `ofs start` polls, and a red commit
# on main starts one task that enters at the stage `mend` (docs/delivery.md, "When the target
# branch is red"). Read factory/land/strategy.mjs first: as shipped it asks a person every time.
enabled: false
triggers:
  # Every ten minutes, read in UTC. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
# Where the task of an item starts, instead of at the blueprint's start.
stage: mend
x-ofs:
  poll:
    # Lists main's newest commit when a check its rules require has failed there and has ended
    # (poll/main.mjs). Needs `gh` signed in on this machine; without it nothing is listed.
    run: node poll/main.mjs
    timeoutSeconds: 60
    maxItems: 1
---
The target branch is red: a required check failed on its newest commit. Make it green again.
