---
displayName: Issues labelled factory, claimed
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
x-ofs:
  poll:
    # The work source: `run` lists its items, `claim` claims one before its task is created.
    # Both run in this folder with the machine's cleaned command environment and `gh`.
    run: node source/list.mjs
    # Told OFS_CLAIMANT, OFS_ITEM_KEY, OFS_ITEM_TICKET and OFS_ITEM_BRANCH; prints
    # {"claimed": true} or {"claimed": false, "by": ..., "since": ...}. Without this line
    # nothing is claimed, and two runtimes polling the same issues both start them.
    claim: node source/claim.mjs
    timeoutSeconds: 60
    maxItems: 1
---
An issue of the repository was labelled for the factory. Make the change it asks for.
