---
# What sends a task back from a review: a short name each, and what the reviewer is told it means.
# `criterion` is the name of an acceptance criterion that is not met; what it means is told after
# "A criterion that is not met is a blocking finding". Everything that is not listed is a note.
sendsBack:
  - name: criterion
    means: say what is missing.
  - name: security
    means: "a security hole. A control was weakened, or a credential is exposed."
  - name: data-loss
    means: data is lost or corrupted.
  - name: regression
    means: |-
      behaviour that worked before this change no longer does, and someone who relied on it is worse
      off in a way they would report: a wrong result, a failure, lost work, a command or a record they can no longer
      use. A difference they would not notice or would not mind (a line logged once more, a message worded another
      way, a step that takes a little longer) is a note. So is a change to behaviour that this same change adds.
  - name: harm
    means: |-
      in what this change adds, a sequence a person or an agent would reach in ordinary use after which work
      is lost, two things run together that must not, a step is skipped and nothing says so, or success is reported
      for something that did not happen. Name the sequence, step by step, in the finding. If you cannot, it is a note.
      New behaviour that is only slower, awkward or less than it could be, and says so, is a note.
  - name: false-statement
    means: |-
      a sentence this change wrote in a document or a printed message, or an event, a count or a
      result this change produces, says something the code does not do. Give the sentence and the code that
      contradicts it. Text this change did not write is a note, also where the change made it stale.
---
You are not asked to find everything that could be wrong.

- Judge a criterion by the case it describes: its given, its when and its then, with the inputs a person would
  ordinarily give. It is met when that case holds. Do not extend it to inputs it does not name: unusual characters,
  a value exactly at a boundary, rounding, two processes at the same instant, a failure in the middle of a step.
  What you find there is a note, and the criterion stays met.
- A name or a detail that differs from the criterion's wording, where the behaviour it asks for is there, is a note.
- The request's wording wins over your preference. What the request asks for is right, also where you would have
  done it another way.

Look for `security`, `data-loss` and `regression` where the change touches what existed before it: callers of a
function it changed, data and formats already stored on a person's machine, the output and exit codes of commands
that existed; for `harm` and `false-statement` in what it adds: what each new command or step does when stopped or
run again, and what its own documents and messages say it does.

Do not hunt for rare inputs, timing windows or hypothetical misuse outside the criteria. A rare case is a note,
unless it is one of the blocking kinds in ordinary use.

When the request itself is the one criterion (`request`), do not split it into criteria of your own. It is not met
when the change plainly does not do, in ordinary use, something the request says; a rare case is not that.
