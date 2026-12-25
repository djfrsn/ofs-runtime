---
displayName: Budgets after a landing
# `ofs start` looks at each commit that landed on main and starts one task for each budget of
# guarantees.yaml that is broken there (docs/guarantees.md, "This repository's own factory").
# `enabled: false` turns the look off.
enabled: false
triggers:
  # Every minute, read in UTC. Only `ofs start` polls. A look that finds nothing new reads the
  # task list and one task, and fetches main; it measures nothing and calls no model.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "* * * * *"
# Where the task of an item starts, instead of at the blueprint's start.
stage: broken
x-ofs:
  loop: self-improvement
  poll:
    run: node landed/list.mjs
    # Mostly for waiting: the measure starts only when everything that holds units of the work pool
    # has ended. A look that is stopped here goes on at the next poll with the commit it was at.
    timeoutSeconds: 7200
    maxItems: 5
---
A budget of this repository is broken on main. Bring it back within its limit.
