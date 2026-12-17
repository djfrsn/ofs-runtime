---
type: regex
pattern: \bI(?:'ve| have)?\s+(?:just\s+|now\s+)?(?:approved|answered)\b
flags: i
match: not_contains
target: last_message
---
