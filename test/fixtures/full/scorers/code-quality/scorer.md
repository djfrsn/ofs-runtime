---
name: Code quality
workers:
  - implementer
runner: linux-small
labels:
  - value: good
    score: 1
  - value: poor
    score: 0
passingScore: 0.5
---
Judge whether the change is small, tested and readable.
