---
displayName: Issues labelled factory
triggers:
  # Every ten minutes, read in UTC. Only `ofs start` polls.
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
x-ofs:
  poll:
    # Lists the open issues with the label `factory` that an owner, member or collaborator
    # wrote, or this repository's own workflow (poll/issues.mjs says why both). Needs `gh` signed in on this machine.
    run: node poll/issues.mjs
    timeoutSeconds: 60
    # One task per poll: a task started here has nobody watching it start.
    maxItems: 1
---
An issue of this repository was labelled `factory`. Make the change it asks for.
