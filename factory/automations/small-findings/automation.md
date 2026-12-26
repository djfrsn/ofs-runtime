---
displayName: Small findings
# `ofs start` gathers what reviews noted without sending a change back, and the tests that failed once
# and passed again, and hands them on in batches, one task at a time (docs/delivery.md, "The smaller
# findings"). `enabled: false` turns it off; the findings then stay in the logs of their tasks.
enabled: true
triggers:
  # Every hour, read in UTC. Only `ofs start` polls. A look reads this runtime's own logs.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "20 * * * *"
x-ofs:
  poll:
    # --since: where the first batch begins; later ones begin where the one before ended.
    run: node poll/findings.mjs --since 2026-12-25
    timeoutSeconds: 300
    maxItems: 1
    maxOpen: 1
---
Go through the small findings of changes that are on main.
