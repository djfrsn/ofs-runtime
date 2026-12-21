---
displayName: Issues labelled ready
triggers:
  # The schedule: five fields read in UTC, or @hourly, @daily, @weekly. A poll that was due
  # while no runtime ran is run once when `ofs start` starts, not once per missed time.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/15 * * * *"
x-ofs:
  poll:
    # Run like a command stage's command: the machine's cleaned command environment, this
    # factory's folder as its directory. It prints one JSON object per line: `key` and
    # `request`, and optionally `ticket` and `criteria`. A key starts a task once ever.
    run: node inbox/list.mjs
    timeoutSeconds: 60
    # Most tasks one poll starts; more new items wait for a later poll.
    maxItems: 10
---
An issue of the tracker is labelled ready. Make the change it asks for.
