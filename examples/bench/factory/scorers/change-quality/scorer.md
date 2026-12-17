---
name: Change quality
description: Judges whether the implementer's change is correct, small and verified.
workers:
  - implementer
labels:
  - value: solid
    score: 1
    description: The change does what was asked, stays in scope, and the tests were run and pass.
  - value: unverified
    score: 0.5
    description: The change looks right, but there is no evidence that the tests were run.
  - value: wrong
    score: 0
    description: The change is incorrect, out of scope, or a test was weakened.
passingScore: 0.75
samplingRate: 100
x-ofs:
  validation:
    minSamples: 20
    minAgreement: 0.8
---
Read the request, the implementer's turns and the check results.

Choose `solid` only when the change addresses the request, touches nothing unrelated, and
the transcript or the checks show the tests passing. Choose `unverified` when the change
is plausible but nothing shows that it was tested. Choose `wrong` when the change is
incorrect, edits files outside the task, or makes a test pass by weakening it.
