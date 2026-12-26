---
displayName: What the landing sent back
# `ofs start` gathers the changes that the landing sent back and the repairs of main that ended, and one
# short task records for each what its implementer could have done to catch it earlier (docs/improve.md,
# "What the landing sent back"). Nothing starts from what it records.
# To turn it off, write `enabled: false`: nothing is gathered then, what was recorded stays, and when it
# is on again it takes up what happened meanwhile.
enabled: true
triggers:
  # Every hour, read in UTC. Only `ofs start` polls. A look reads those of this
  # runtime's own logs that changed since the look before, asks no model and holds no run slot. A task
  # starts when three have come together or the oldest has waited a day.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "50 * * * *"
# Where the task of a batch starts, instead of at the blueprint's start.
stage: send_backs
x-ofs:
  loop: self-improvement
  poll:
    # --since: nothing from before this day is handed on.
    run: node poll/send-backs.mjs --since 2026-12-25
    timeoutSeconds: 600
    maxItems: 1
    maxOpen: 1
---
Say for each failure below what would have caught it before the landing.
