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
    # Told OFS_CLAIM_ACTION (claim, which also renews; or end), OFS_CLAIMANT, OFS_ITEM_KEY,
    # OFS_ITEM_TICKET and OFS_ITEM_BRANCH. For a claim it prints {"claimed": true} or
    # {"claimed": false, "by": ..., "since": ...}. Without `claim` nothing is claimed, and two
    # runtimes polling the same issues both start them.
    claim:
      run: node source/claim.mjs
      # How long a claim stands after its runtime last renewed it (at every poll while its
      # task has not ended). A day: a machine closed overnight keeps its work.
      leaseSeconds: 86400
    timeoutSeconds: 60
    maxItems: 1
---
An issue of the repository was labelled for the factory. Make the change it asks for.
