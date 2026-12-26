---
displayName: Deploys
triggers:
  # Every minute. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "* * * * *"
# Where the task of a release starts, instead of at the blueprint's start.
stage: deploy
x-ofs:
  poll:
    # One item, the newest release. A release starts one task, ever: one that failed is not tried again.
    run: node deploy/loop.mjs list
    timeoutSeconds: 120
    maxItems: 1
    # Two releases are never put to work at once.
    maxOpen: 1
---
Put a release to work, and go back to the version before when it is not healthy.
