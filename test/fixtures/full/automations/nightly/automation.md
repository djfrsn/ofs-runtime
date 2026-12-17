---
displayName: Nightly maintenance
worker: implementer
runner: linux-small
requiredRepos:
  - owner: fixture-org
    name: tools
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 3 * * *"
  - provider: schedule
    event: cron_fired
    schedule:
      name: weekly
      cron: "@weekly"
  - provider: github
    event: issue_labeled
    filter:
      labels: [ready]
---
Update dependencies and open a pull request if anything changed.
