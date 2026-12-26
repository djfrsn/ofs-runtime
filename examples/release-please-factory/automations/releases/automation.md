---
displayName: Releases
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
stage: tested
x-ofs:
  poll:
    # What follows `list` prints the newest tested commit of main: here the newest green run of the
    # workflow `ci.yml`.
    run: >-
      node release/tested.mjs list
      gh run list --repo example/demo-app --workflow ci.yml --branch main --event push
      --status success --limit 1 --json headSha --jq .[0].headSha
    timeoutSeconds: 300
    maxItems: 1
    # Two releases never run at once.
    maxOpen: 1
---
Release a tested commit of main.
