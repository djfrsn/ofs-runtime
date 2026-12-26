# Benchmark: agents and models

A small comparison of agent and model combinations, made with the runtime's own benchmark
feature (`ofs bench`, see [`measure.md`](measure.md)) on the reproducible fixture in
[`examples/bench`](../examples/bench). It shows that the runtime drives different agents through
the same tasks and measures them the same way. It is **not** a ranking of models: three tiny
tasks, one trial each.

- Suite: `examples/bench/factory/benchmarks/agents` (the three fixture tasks, pinned to commit
  SHAs). Each trial ran in a clean git worktree at the task's commit.
- **Pass or fail comes from code**: each task's check commands (the task's tests plus hidden
  cases the agent never sees). The LLM judge gives a second opinion, which no report shows: it is not validated.
- Date: 2026-12-17, on one Mac. Runs `b-tsqd4t` (first four configurations) and `b-sv4g65`
  (the fifth).
- Runtime: commit `6d20580` (v0.1.0) plus the suite file.

## Results

| Configuration | Agent (adapter) | Model | fix-median | add-word-count | extract-discount | Code checks passed | Mean time | Tokens in / out (all 3) | Cost reported (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus` | Claude Code (`claude-code`) | `opus` | pass | pass | pass | 3 of 3 | 16.6 s | 293,694 / 3,635 | 0.4607 |
| `claude-sonnet` | Claude Code (`claude-code`) | `sonnet` | pass | pass | pass | 3 of 3 | 12.7 s | 438,256 / 2,899 | 0.3550 |
| `qwen-local-opencode` | OpenCode (`opencode`) | `incoai/Qwen3.8-27B-Splash`, served locally | pass | pass | pass | 3 of 3 | 21.5 s | 41,673 / 468 | not reported (local model) |
| `openai-sol-codex` | Codex (`codex`) | `gpt-6.1-sol` | not run | not run | not run | **not run** (see below) | n/a | n/a | n/a |
| `openai-luna-codex` | Codex (`codex`) | `gpt-5.6-luna` | pass | pass | pass | 3 of 3 | 20.7 s | 50,719 / 392 | not reported |

Per trial:

| Configuration | Task | Outcome | Time | Tokens in / out | Cost (USD) |
| --- | --- | --- | --- | --- | --- |
| `claude-opus` | fix-median | pass | 18.5 s | 113,164 / 1,365 | 0.1675 |
| `claude-opus` | add-word-count | pass | 14.4 s | 90,044 / 1,090 | 0.1448 |
| `claude-opus` | extract-discount | pass | 16.9 s | 90,486 / 1,180 | 0.1484 |
| `claude-sonnet` | fix-median | pass | 13.6 s | 168,158 / 926 | 0.1244 |
| `claude-sonnet` | add-word-count | pass | 12.0 s | 134,230 / 714 | 0.1092 |
| `claude-sonnet` | extract-discount | pass | 12.6 s | 135,868 / 1,259 | 0.1215 |
| `qwen-local-opencode` | fix-median | pass | 24.6 s | 13,941 / 195 | n/a |
| `qwen-local-opencode` | add-word-count | pass | 17.5 s | 13,493 / 83 | n/a |
| `qwen-local-opencode` | extract-discount | pass | 22.5 s | 14,239 / 190 | n/a |
| `openai-luna-codex` | fix-median | pass | 20.3 s | 18,512 / 110 | n/a |
| `openai-luna-codex` | add-word-count | pass | 17.9 s | 15,960 / 113 | n/a |
| `openai-luna-codex` | extract-discount | pass | 23.9 s | 16,247 / 169 | n/a |

The judge (Claude Haiku, unvalidated) agreed with the code checks on all 12 trials above. Its
own usage is not in the figures: 0.36 USD reported for 15 verdicts.

## Not run: the Sol model through Codex

The plan was "Sol 6.3" through Codex. Codex (`codex-acp` 1.1.7, Codex CLI 0.156.1) lists two
models on this machine: `gpt-6.1-sol` and `gpt-5.6-luna`. There is no `gpt-6.3-sol` in the list.
With the account Codex is signed in to (a ChatGPT account), the provider rejected both Sol ids
with HTTP 400 `model_not_found` ("not supported when using Codex with a ChatGPT account"): the
listed `gpt-6.1-sol` in the benchmark, and `gpt-6.3-sol` in a one-word check with the Codex CLI.
So no Sol trial ran.

In the run recorded above this showed up as three "fail" outcomes of about 6 seconds each: Codex
returned the provider's error as the text of its reply, the runtime found no result block, asked
again up to its limit, and then ran the checks on an unchanged worktree. Those three rows say
nothing about the model and are reported here as not run. The runtime now reports them that way
itself: a trial that made no tool call, returned no result block and changed nothing, whose
turns carried the provider's error, is an error of the configuration that did not run, kept out
of the pass rates, and the run fails (see [`measure.md`](measure.md), "A configuration
that could not run"). `gpt-5.6-luna` through the same adapter is included instead, so that the
Codex adapter is represented.

## How to read the numbers

- **One trial per task.** Differences in time are within what a second run could reverse.
- **Token counts are not comparable across agents.** Each agent reports its own usage; Claude
  Code's input figure includes its large cached system prompt on every turn, the others report
  far less. Compare tokens only within one agent.
- **Cost is what the agent reported.** Claude Code reports an API-price figure even when the run
  is billed to a subscription. OpenCode and Codex reported none.
- **Permissions.** Claude asked the runtime before each tool call. Codex and OpenCode did not
  ask; their own sandbox or settings applied (see the README's adapter table).
- The tasks are easy on purpose: they exist to check the machinery. Every working configuration
  passed all of them, so this run does not separate the models.

## Reproduce

```sh
# 1. The fixture repository (same commit SHAs on any machine) and the factory.
node examples/bench/make-repo.mjs ~/bench/ofs-bench-fixture
ofs register examples/bench/factory --checkout example/ofs-bench-fixture=$HOME/bench/ofs-bench-fixture

# 2. Run the configurations your agents can serve (model ids differ per account).
#    Three tasks are a try-out of one configuration at a time; `ofs start` must be running.
ofs bench agents --factory examples/bench/factory --configuration claude-opus --trials 1 --wait
ofs bench agents --factory examples/bench/factory --configuration claude-sonnet --trials 1 --wait
```

For the local model, start an OpenAI-compatible server on port 8000 and point OpenCode at
[`examples/bench/opencode.splash.json`](../examples/bench/opencode.splash.json), which declares
that server as a provider, through the machine config:

```yaml
# ~/.ofs/config.yaml
adapters:
  opencode:
    env:
      OPENCODE_CONFIG: /absolute/path/to/ofs-runtime/examples/bench/opencode.splash.json
```

Then `ofs bench agents --factory examples/bench/factory --configuration qwen-local-opencode --trials 1 --wait`.
Change the model name in both the JSON file and the suite to the one your server serves.

## Reviewer cases with an answer key

`ofs bench reviewers` ([`review.md`](review.md#measuring-reviewers-ofs-bench-reviewers)) replays a
case given as plain files. With an **answer key** such a case is also scored: it may hold several
planted defects, or none. Without a key it is replayed and not scored, as before.

```sh
ofs bench reviewers --case-dir cases/retry-queue --case-dir cases/rename --keys keys --configuration sonnet
```

`--keys <dir>` names the folder the keys are in, one `<dir>/<case>/key.json` per case. The reviewer
must not be able to read the key, so nothing of it goes into a prompt, and a key is refused when it
is in a case directory or in the repository `checkout.txt` names. A case without a key in `<dir>`
is named on stderr.

### The key

```json
{
  "base": "<commit>",
  "kinds": ["regression", "omission"],
  "defects": [
    {
      "id": "d1",
      "kind": "regression",
      "severity": "blocking",
      "file": "src/queue.ts",
      "lines": [120, 134],
      "also": [{ "file": "src/worker.ts", "lines": [40, 44] }],
      "criterion": 3,
      "what": "...",
      "whyReal": "...",
      "proof": "...",
      "testsRemoved": ["..."]
    }
  ],
  "tempting": [{ "what": "...", "whyNot": "...", "file": "src/queue.ts", "lines": [12, 15] }]
}
```

| Field | What |
| --- | --- |
| `base`, `kinds` | The commit the change was made on, and the kinds of defect in it. For the reader; not scored |
| `defects` | The planted defects (required). An empty list means the change is clean |
| `defects[].id` | The name the report uses; once per key |
| `defects[].severity` | `blocking`: a review should send the change back for it. `minor`: it should be a note |
| `defects[].file`, `lines` | Where the defect is, in the new version of the file: the first and the last line |
| `defects[].also` | Optional: other places a finding may name for the same defect |
| `defects[].criterion` | Optional, for a defect by omission: the number of the acceptance criterion the change does not meet (3 is `AC3`; 1 is the request when the case has no criteria) |
| `defects[].what` | What is wrong (required) |
| `defects[].kind`, `whyReal`, `proof`, `testsRemoved` | Why it is a defect and how that was shown. For the reader; not scored |
| `tempting` | What looks wrong and is not: `what`, `whyNot`, and optionally the `file` and `lines` a finding is matched by |

A field that is not in this table is an error, so a misspelt one cannot change a score.

### How a finding is matched

Each finding goes to one place, the first of these that fits:

1. **A defect, by its lines.** The finding names the file and a line in the range of the defect or
   of one of its `also` places. The range is exact: the `tolerance` of a suite does not apply.
   **Where one defect's range lies inside another's, the finding is matched to the narrowest range
   it overlaps**, and to that defect only. Of two equally narrow ones it goes to one that no
   earlier finding matched, in the order of the key.
2. **A `tempting` entry**, by its file and lines. An entry without them matches nothing.
3. **A defect by its criterion.** The finding blocks as `criterion`, the review marked the defect's
   criterion not met, and the finding names that criterion's id (`AC3`) or it is the only
   criterion not met.
4. Otherwise it is unmatched, and listed.

A defect with a `criterion` is also caught, with no finding matched to it, when the review marks
that criterion not met.

### The scores

Per configuration, over all its reviews (with `--trials` each run counts). `--json` has them under
`key` in `configs[]`, and per review under `key` in `reviews[]`, with each defect by its id.

| Score | What |
| --- | --- |
| blocking caught / planted | Blocking defects that a finding or an unmet criterion matched, of those planted |
| blocked / blocking | Blocking defects that were caught **and** the review sends the change back, for this or another reason. Caught and not blocked is `found, not blocked`: seen, and let through as a note |
| minor caught / planted | Minor defects matched. A minor defect that is noted is a right answer |
| over-strict | Minor defects the review blocks on: a finding matched to it blocks, or its criterion was marked not met under rules that list `criterion` |
| false alarms / clean | Reviews of a clean case whose verdict sends the change back, of all reviews of clean cases |
| unmatched blocking, unmatched notes | Findings that match no defect, by whether they block. The table has the total and a row per review, `--json` a count per case. Those on a `tempting` entry are included, and listed under it |

A review that gave no valid result catches nothing and is no false alarm; it is in `errors`. Time,
tokens and cost are in the main table with those of every other case. The cases with a key are left
out of that table's `caught / planted` and `false alarms / clean`, which count the suite's cases.
