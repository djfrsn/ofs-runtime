---
displayName: QA after merge
# `ofs start` looks for changes that landed and has an agent that did not review them try to break
# them, one at a time (docs/review.md, "An agent that checks after the merge"). Off: without it only
# `ofs qa check` starts a check. `enabled: true` turns it on.
enabled: false
triggers:
  # Every ten minutes, read in UTC. Only `ofs start` polls. A look reads the factory's log.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
x-ofs:
  loop: qa
  poll:
    # Every change of high risk, and one in five of the others: the task's id says which.
    landed:
      oneIn: 5
    maxOpen: 1
---
Checks what landed.
