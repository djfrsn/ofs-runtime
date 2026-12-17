Write a short note for the person who decides whether this change is merged. Change no file.

Read the diff of the task branch against its base (`git diff "$(git merge-base HEAD origin/HEAD)" HEAD`,
and `git log` for the commits). Say, in plain words and without praise:

1. What the change does, in two or three sentences.
2. The files that matter most, and anything a reader would not expect from the request.
3. What is not covered: behaviour without a test, a document not updated, a follow-up the change
   needs.

Report only what you read in the diff. Do not repeat what the implementer claimed.
