---
displayName: Releases
# `ofs start` looks for the newest tested commit of main and starts one task that releases it
# (docs/releasing.md). `enabled: false` turns it off; when it is on again, the next release holds what
# landed meanwhile.
enabled: true
triggers:
  # Every ten minutes. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
# Where the task of a commit starts, instead of at the blueprint's start.
stage: tested
x-ofs:
  poll:
    # What follows `list` prints the newest tested commit; without GitHub, a command of your own stands
    # there. One commit starts one task, ever.
    run: node release/tested.mjs list node land/tested-commit.mjs
    timeoutSeconds: 300
    maxItems: 1
    # Two releases never run at once.
    maxOpen: 1
---
Release a tested commit of main, and nothing after it.
