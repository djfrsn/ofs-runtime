---
name: Review quality
description: Judges whether a review caught the problems that matter.
stages:
  - review
labels:
  - value: thorough
    score: 1
    description: Every finding is specific and the important problems are covered.
  - value: shallow
    score: 0.4
    description: The review missed an important problem or its findings are vague.
  - value: missing
    score: 0
    description: No useful review was given.
passingScore: 0.7
samplingRate: 50
---
Read the change and the review of it.

Choose `thorough` when the review names each real problem with its file and gives a
clear verdict. Choose `shallow` when it misses an important problem or stays vague.
Choose `missing` when there is no usable review.
