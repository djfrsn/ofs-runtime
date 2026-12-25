---
displayName: Self-healing
# `ofs start` polls, and a red commit on main starts one task that enters at the stage `mend`
# (docs/delivery.md, "When the target branch is red"). What it does about the commit is the
# strategy's choice: MEND_STRATEGY in factory.yaml. `enabled: false` turns the watch off.
enabled: true
triggers:
  # Every minute: the wait until a red main is seen is part of the time it is red. A poll makes
  # two or three calls to the forge. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "* * * * *"
# Where the task of an item starts, instead of at the blueprint's start.
stage: mend
x-ofs:
  loop: self-improvement
  poll:
    # Names the commit that made main red as soon as one required check has failed on it, going
    # back past commits that nothing can be said of yet (poll/main.mjs). Needs `gh` signed in on this machine; without it nothing is listed.
    run: node poll/main.mjs
    timeoutSeconds: 60
    maxItems: 1
---
The target branch is red: a required check failed there. Make it green again.
