# Guarantees of an application

What an application promises about itself, written down in the application and checked by a tool
that needs no factory: a budget a number must stay under, a number that must not get worse, a
replay or a stress scenario that must pass. The format is one file, `guarantees.yaml`; the
checker is [`guarantees/check.mjs`](../guarantees/check.mjs), which imports nothing of the runtime
and needs only Node and the `yaml` package.

```sh
node guarantees/check.mjs --file examples/guarantees/guarantees.yaml
```

```text
kept: small-module: 317 bytes is within the limit of at most 1000 bytes. (The module stays small enough to put in a page.)
kept: open-todos: 1 TODO comments is no worse than the pin of 1 TODO comments. (The number of things left to do in the source does not grow.)
...
```

[`examples/guarantees/`](../examples/guarantees) is that application, with a guarantee of each kind. This
repository's own guarantees are in [`guarantees.yaml`](../guarantees.yaml), with stress scenarios that run the
runtime under load ([`stress.md`](stress.md)).

## The format

```yaml
version: 1
guarantees:
  - id: start-time              # unique in the file: letters, digits, ".", "_" and "-"
    says: The command answers at once.  # the promise, for a person
    kind: budget
    measure:
      run: [node, bench/start.mjs]
      unit: ms
      runs: 5                   # the median of five runs; default 1
      timeoutSeconds: 20        # for each run; default 60
    max: 100                    # or min: exactly one of the two

  - id: bundle-size
    says: The page gets no heavier.
    kind: ratchet
    measure:
      run: [node, bench/bundle.mjs]
      path: total.gzip          # the last line is JSON, and the number is here in it
      unit: kB
    direction: lower            # which way is better: lower or higher
    pin: 212.5                  # or { file: pins.json }
    tolerance: 2%               # or a number in the measure's unit; default 0

  - id: recorded-orders
    says: Every order recorded last year still gives the same invoice.
    kind: replay
    run: [node, replay/orders.mjs]
    withinSeconds: 120

  - id: busy-hour
    says: Memory stays bounded under the load of the busiest hour.
    kind: stress
    run: npm run load-test
    shell: true
    withinSeconds: 300
    measure:                    # optional: starts with the scenario, waits for the load itself
      run: [node, bench/memory.mjs]
      unit: MB
    max: 512                    # needed with a measure: max or min
```

Every guarantee has an `id`, a sentence `says` and a `kind`:

| Kind | Broken when |
| --- | --- |
| `budget` | The number is over `max`, or under `min` |
| `ratchet` | The number is worse than the `pin` by more than the `tolerance`. A better number never breaks it |
| `replay` | The command does not exit 0, or runs past `withinSeconds` |
| `stress` | As a replay; and, with a `measure`, when the number is over `max` or under `min` |

**A measure** is a command that exits 0 and whose last line of standard output (blank lines after
it do not count) is a number and nothing else, or with `path` one line of JSON. The path is keys and list
positions joined by dots (`results.0.p95`), and what it leads to must be a JSON number.
With `runs`, the runs go one after another, and one that gives no number makes the whole
measure give none.

**A command** is a list, the program and its arguments, and is started without a shell. With
`shell: true` beside it, it is one line for the machine's shell (`sh`, or `cmd.exe` on Windows).
On Windows a program that is a `.cmd` file, such as `npm`, needs the shell. A command runs in the
folder of the `guarantees.yaml`, with the environment of the checker and no input. Past its time
it is stopped with the processes it started; one whose own parent had already ended is not found.

**A pin** is a number in the file, or `{ file: <path> }`: a JSON file, relative to the
`guarantees.yaml`, that holds numbers by the ids of guarantees (`{ "bundle-size": 212.5 }`). A
percentage is of the pin.

**A stress measure** starts together with the scenario; the checker does not wait for the load to
be there. If the scenario needs time to come up, the measure's own command must do the waiting,
or its number is taken before the load. When the scenario ends before the measure has given its
number, the number was not taken under the load and the guarantee could not be measured. When
the scenario itself fails, that is the finding, whatever the number was.

The JSON Schema is [`guarantees/schema.json`](../guarantees/schema.json), and the checker
validates against it before it runs anything. A key it does not know is an error that names the
key. One rule is checked beside the schema: two guarantees cannot have the same id.

## The checker

```text
node guarantees/check.mjs [--file <path>] [--only <id>...] [--kind <kind>...] [--json] [--update-pins]
```

| Flag | |
| --- | --- |
| `--file` | The file. Default: `guarantees.yaml` in the current folder |
| `--only` | Run only the guarantees with these ids |
| `--kind` | Run only these kinds. With `--only`, a guarantee must fit both |
| `--json` | Print one JSON object instead of a line for each guarantee |
| `--update-pins` | Move the pin of each ratchet whose number is better than it |

Guarantees run one at a time, in the order of the file, so that one does not disturb another's
number. Without `--json` each gives one line as soon as it is known: `kept`, `broken`,
`could not be measured` or `pin not moved`, then its message and its promise.

| Exit code | |
| --- | --- |
| 0 | Every guarantee that ran is kept |
| 1 | At least one is broken, and none is an error as in 2 |
| 2 | At least one could not be measured, or its pin could not be moved (also when another is broken), or nothing was run: the file or the command line is not valid, or no guarantee fits `--only` and `--kind` |

**Moving a pin.** `--update-pins` moves a pin only to a better number, and never to a worse one:
to loosen a promise, a person edits the file. In a `guarantees.yaml` only the number changes;
a pins file is written again as indented JSON. The file is replaced whole, right after the
guarantee was measured, so a run that is stopped halfway has moved some pins and not others, and
running it again is safe. A pin is left as it is when somebody changed it while the measure ran,
or when it is a YAML anchor or alias another place shares; the guarantee's status is then
`error`, because what was asked for was not done, and its line begins with `pin not moved` and
says why.

**Stopping the checker.** On an interrupt or a termination signal it ends the command that is
running and exits with 128 plus the signal's number. Killed outright (`SIGKILL`, or any forced
end on Windows) it cannot do that. On macOS and Linux its commands are in its process group, so
ending the group ends them too, except one that made a group of its own.

## A finding

With `--json` the checker prints `{ "version": 1, "findings": [...], "errors": [...] }`: one
finding for each guarantee that ran, or, when nothing was run, no finding and the reasons in
`errors`.

```json
{
  "id": "start-time",
  "kind": "budget",
  "status": "broken",
  "says": "The command answers at once.",
  "measured": 120,
  "limit": 100,
  "unit": "ms",
  "message": "120 ms is over the limit of 100 ms; bring it back to 100 ms or less.",
  "command": "node bench/start.mjs",
  "seconds": 1.204
}
```

| Field | |
| --- | --- |
| `id`, `kind`, `says` | As in the file |
| `status` | `kept`, `broken`, or `error`: it could not be measured, or its pin could not be moved |
| `measured` | The number; `null` when there is none. Of a replay, and of a stress scenario without a measure or that failed: the seconds it ran |
| `limit` | `max` or `min`; where `measured` is seconds, `withinSeconds`. Not on a ratchet |
| `pin` | On a ratchet, instead of `limit`: the pin the number was held against, before any move; `null` when there is none |
| `unit` | Of `measured` and of `limit` or `pin` |
| `message` | One sentence to act on |
| `command` | The command as one line: of a budget and a ratchet the measure's, of the others their own |
| `seconds` | How long the whole guarantee took |

## From a factory

The checker is a command like any other, so a factory calls it where it calls its tests: as a
check of a stage (`x-ofs.checks`, `run: node guarantees/check.mjs`), where an exit code other than
0 sends the output back to the agent, or as a command stage
([`execution.md`](execution.md#a-command-stage)) that maps the exit codes 1 and 2 as it sees fit.
It adds nothing to a task's time until a factory does so, and it records nothing: what a run found
is in what it printed. No factory of this repository calls it yet.

## Not built

- Routing findings into tasks: the runtime does not read the `--json` answer. This repository's own
  workflow does, and opens an issue that its factory polls ([`stress.md`](stress.md#on-a-schedule)).
- Setting budgets when work is planned.
- This repository's own pins (`quality/pins/`) in this format. They stay as they are
  ([`quality.md`](quality.md)).
- Packaging: the checker is run from a checkout of this repository. It is not in the
  published package and has no command of its own.
