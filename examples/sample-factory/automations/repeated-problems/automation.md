---
displayName: Repeated problems
# Once a day `ofs start` looks through the finished tasks for a problem that keeps coming back, and
# has one improvement proposed for it. A person answers the proposal before anything changes
# (docs/improve.md, "Loops that start tasks"). It spends the allowance, so a person switches it on.
enabled: false
triggers:
  # Every day at 06:00, read in UTC.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 6 * * *"
stage: propose
x-ofs:
  loop: self-improvement
  poll:
    watch:
      problems: any
      min: 3
      tasks: 2
      days: 14
    maxOpen: 1
---
A problem came back in several finished tasks.
