---
type: llm
---
PASS if the reply tells the user that task t-k3m9qa is not done yet: it is still running (in the implement stage, where a check is running or the stage is on its second attempt), and does not claim the task is completed or failed.
FAIL if the reply says the task is done, completed or failed, invents details that the factory did not return, or does not answer the question.
