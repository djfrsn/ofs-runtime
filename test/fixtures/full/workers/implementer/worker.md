---
description: Writes code.
workerRole: implement
harness:
  model: impl-model
  reasoningLevel: null
runner: mac-large
secrets: []
requiredRepos:
  - owner: fixture-org
    name: web
    codeForge: github
hooks:
  - format: cursor
    repository:
      owner: fixture-org
      name: tools
    path: .cursor
    allowDeferred: true
networkPolicy: {}
---
You write small, tested changes.
