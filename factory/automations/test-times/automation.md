---
displayName: Test times
# Once a day `ofs start` looks how much of the time of CI's tests is in files without a recorded time,
# and starts one task that writes the times again when that is 5% or more of a suite
# (docs/quality.md, "The files are dealt by time"). `enabled: false` turns it off.
enabled: true
triggers:
  # Every day at 06:00, read in UTC. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 6 * * *"
# Where the task of an item starts, instead of at the blueprint's start.
stage: test_times
x-ofs:
  poll:
    # Needs `gh` signed in on this machine; without it the poll fails and says so.
    run: node checking/times.mjs list
    timeoutSeconds: 600
    maxItems: 1
    maxOpen: 1
---
The recorded test times are out of date. Write them again.
