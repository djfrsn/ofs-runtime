---
displayName: Failed grades
# Once a day `ofs start` looks for finished tasks that the scorer `quality` failed, and has one
# improvement proposed for them. While the scorer is not validated it starts nothing
# (docs/measure.md, "Hidden until validated"). It spends the allowance, so a person switches it on.
enabled: false
triggers:
  # Every day at 06:30, read in UTC.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "30 6 * * *"
stage: propose
x-ofs:
  loop: self-improvement
  poll:
    watch:
      grades: quality
      min: 3
      tasks: 2
      days: 14
    maxOpen: 1
---
A judge that is validated failed several finished tasks.
