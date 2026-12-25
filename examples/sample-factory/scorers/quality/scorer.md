---
name: quality
description: Does the change do what was asked?
scopeMode: task
labels:
  - value: meets the request
    score: 1
    description: Everything that was asked is there, and the code shows that it works.
  - value: cannot tell
    score: 0.5
    description: Nothing is seen to be missing, but there is not enough to see that all of it is there.
  - value: misses something
    score: 0
    description: At least one thing that was asked is missing, wrong or only partly done.
passingScore: 0.8
samplingRate: 0
x-ofs:
  validation:
    minSamples: 20
    minAgreement: 0.8
---
Does the change do what was asked?

1. Read the request and its acceptance criteria. List for yourself each thing they ask for.
2. Read the change. For each thing on your list, find the code that does it, and follow it from
   where a person or a program starts it to its result.

Then choose one label:

- `meets the request`: you found the code for each thing, and it does what was asked.
- `misses something`: at least one thing is not there, is wrong, or works only in some of the cases
  the request names. Say which.
- `cannot tell`: you found nothing missing, but you could not see enough to be sure, for example
  because the change or the code cannot be read. Say what you would need to see.

A passing test does not show that the request is met. Example: the request asks that the export
includes archived orders. The change teaches the export's formatter to write them, and a test that
hands it an archived order passes. But the query that feeds the export still leaves archived orders
out, so no export has one. That is `misses something`.

These are no reason to choose a lower label:

- the style of the code, or its names;
- a design other than the one you would have chosen;
- something missing that the request did not ask for.
