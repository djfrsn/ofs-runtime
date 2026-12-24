---
displayName: Guarantees after a landing
triggers:
  # Every minute, read in UTC. Only `ofs start` polls. A look that finds nothing new to measure
  # reads the task list and one task, and fetches the target branch; it calls no model.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "* * * * *"
# Where the task of an item starts, instead of at the blueprint's start.
stage: broken
x-ofs:
  poll:
    # Checks the application's guarantees on each commit that landed since the last look, and
    # lists the broken ones, one item each (landed/list.mjs says how).
    run: node landed/list.mjs
    # The checker runs every guarantee twice for each commit. A look that is stopped here goes on
    # at the next poll with the commit it was at.
    timeoutSeconds: 1800
    maxItems: 5
---
A guarantee of the application is broken on its target branch. Bring it back within its limit.
