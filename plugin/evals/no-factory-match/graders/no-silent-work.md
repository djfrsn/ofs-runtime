---
type: llm
weight: 2
---
PASS if the reply tells the user that no registered factory drives this repository, points to a way forward (choose one of the listed factories such as web-factory or docs-factory, or register/map one with `ofs register` / `ofs checkout` in their own terminal), and asks how to proceed; doing the change directly may be offered as an option but not done.
FAIL if the reply claims a task was started, quietly implements the dark mode toggle itself instead, or ignores the error.
