---
displayName: Deploys
# `ofs start` looks for the newest release and starts one task that puts it to work on this machine: the
# runner, the control room and the person's own `ofs` (docs/deploying.md, "This repository's own factory").
# Off until this machine was set up for it: `node factory/deploy/keep.mjs <release>` in place of `ofs start`.
enabled: false
triggers:
  # Every five minutes. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/5 * * * *"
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
    # It waits for no free slot longer than it has to: others are waiting for the restart.
    urgent: true
---
Put a release to work, and go back to the version before when it is not healthy.
