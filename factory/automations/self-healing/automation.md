---
displayName: Self-healing
# `ofs start` looks at the runs of main, and each failure that a landing brought starts one repair that
# enters at the stage `mend` (docs/delivery.md, "When the target branch is red"). `enabled: false` turns it off.
enabled: true
triggers:
  # Every minute: the wait until a red main is seen is part of the time it is red. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "* * * * *"
# Where the task of an item starts, instead of at the blueprint's start.
stage: mend
x-ofs:
  loop: self-improvement
  poll:
    # One item for each landing run that brought a failure which is still there (poll/main.mjs). Needs
    # `gh` signed in on this machine; without it nothing is listed.
    run: node poll/main.mjs
    # A look asks the forge once. For a red run that nobody read yet it also reads the jobs and the
    # reports.
    timeoutSeconds: 300
    maxItems: 5
    # First in line, for a run slot and in the work pool.
    urgent: true
---
Main is red. Mend what failed there.
