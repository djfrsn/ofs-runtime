---
stage: triage
enabled: true
triggers:
  - provider: webhook
    event: received
    filter:
      source: alerts
---
Triage the incoming alert.
