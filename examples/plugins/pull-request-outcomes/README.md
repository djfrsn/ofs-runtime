# Pull request outcomes

Says what became of the pull requests a factory opened, after the runtime let go of them: shipped,
abandoned, reviewed for the first time, reverted. It adds the tab **Productivity** to Metrics, rows
to a task's timeline and signals to `ofs improve`. It is the worked example of a plugin that reads another system on a schedule:
events, a job, a setting, a credential, its own records, measures and signals, with the plugin SDK and nothing
else ([`docs/plugins.md`](../../../docs/plugins.md)).

In a checkout of this repository, after `npm install`:

```sh
node examples/plugins/pull-request-outcomes/build.mjs
ofs plugin install examples/plugins/pull-request-outcomes
ofs plugin set example.pull-request-outcomes token --from-env OUTCOMES_TOKEN --factory <factory>
ofs plugin enable example.pull-request-outcomes --factory <factory>
```

**From version 0.1.0.** An installed plugin is a copy, and an id is installed once, so the copy is
replaced:

```sh
node examples/plugins/pull-request-outcomes/build.mjs
ofs plugin uninstall example.pull-request-outcomes
ofs plugin install examples/plugins/pull-request-outcomes
ofs plugin enable example.pull-request-outcomes --factory <factory>
```

`uninstall` keeps its records, its settings and how far it had read (`--purge` would remove them), so
`token` is not set again. It disables the plugin for every factory: enable it again for each that had
it. That also grants the one permission more 0.2.0 asks for, `improve:contribute`. A plugin that was
linked (`ofs plugin link`) is built and enabled again; the runtime does not start it, its measures
included, until then.

- **`token`** is a GitHub token. A fine-grained one needs, for the repositories the factory delivers
  to, the permissions *Pull requests: read* and *Contents: read*. The plugin sends only GET requests.
  `--from-command 'gh auth token'` works too, and gives it all that your own sign-in may do.
- **`address`** is `https://github.com` unless you set that of a GitHub Enterprise server. The token
  is sent there and nowhere else: to `api.github.com`, or to `<address>/api/v3`. It has to be an
  `https` address; `http` is taken for this machine alone.

## Its rules

| Outcome | Rule | Reason |
| --- | --- | --- |
| **Opened** | The first delivery of that pull request the plugin was told of | A task may push to its pull request many times; it opened it once |
| **Shipped** | GitHub says it was merged, at that time. Or it was closed and its target branch has a commit, made since it was opened, whose title ends with its number, `(#123)`: then at the time of that commit | A landing that pushes by itself leaves a pull request that GitHub calls closed and not merged. The number at the end of the title is what such a landing leaves, and what a squash merge writes. A title that only mentions the number does not count. The target branch is the one the pull request names: one that is stacked on another is judged by the branch below it |
| **Abandoned** | It was closed, and neither of the two | Somebody decided against it. When it is opened again, or its commit lands later, the row and the numbers are replaced |
| **First review** | The first review by somebody who is not its author that approved or asked for changes, also when it was dismissed later | It is the wait for a judgement. A comment is not a review: GitHub keeps each comment on a line as a review with the state "commented", and that does not count either. A review by a program counts, as it is not the author's |
| **Reverted** | A commit on the target branch, made at most four weeks after it shipped, says `This reverts commit` and names the commit it shipped as | It is what `git revert` writes. A later fix is not a revert, and a revert in other words is not seen: some squash merges say only `Reverts owner/name#123` |

**A pull request is followed until four weeks after it was settled.** Most reverts come soon, and
following every pull request for good would make each look longer than the one before.

**What could not be read is "not known yet", with the reason**, never a zero and never a guess. A pull
request that is still open is not known to ship or to be abandoned either.

## Its numbers

The host keeps one value of a measure for each task and makes every number of them.

| Measure | Value of a task | Counted at |
| --- | --- | --- |
| Opened | How many pull requests it opened | The first |
| Shipped, Abandoned | How many of them ended so; not known while none did and one is not settled | The first that ended so, or the first that was settled |
| Request to open | From the request of the task to its first pull request | When that was opened |
| Open to first review | Of the first pull request that has a review | That review |
| First review to shipped | Of the first that shipped after a review | When it shipped |
| Reverted | Whether one of those that shipped was reverted | When the first shipped |

The three counts are also the parts of each day's bar. **Open to first review** is the median wait for
the first review, and stands there once and not twice. A task that opened several pull requests, in
several repositories for example, has one value and so one day for all of them: that is what the
interface has ([below](#what-the-interface-lacks)).

## Its signal

A pull request that is still abandoned by the rule above a day after it was closed is a signal for
`ofs improve`: kind `pull-request`, reason `abandoned`, at the time it was closed. When enough tasks have
one, it is a pattern of the factory's improvement report
([`docs/improve.md`](../../../docs/improve.md#signals-of-plugins)).

- **After a day**, because a landing that pushes by itself may close a pull request before its commit
  is on the target branch, and a signal cannot be taken back. One that lands later than that keeps its
  signal, which is still true: it says that no landing had been found after a day.
- **It asks GitHub nothing.** The first look of each UTC day goes through the pull requests the plugin
  follows, by its own records. One that was closed more than four weeks before it was first read is not
  followed, and gives none.

## One look

`task.created` and `task.delivered` are only written down. The job `look` runs every 15 minutes and does
the following for each repository that has a pull request it still follows:

1. It asks for the pull requests of the repository, the one changed last first, and stops at the time
   of the look before. It asks each target branch it follows what commits it gained. What it finds
   something new of is marked unread. When nothing happened and nothing is unreadable these are all
   its requests: one for the repository and one for each branch.
2. It reads each unread pull request whole: the pull request, its reviews, and the commits of its
   target branch since it was opened or shipped. Then it writes down what the rules make of that.

**Nothing is lost when a run ends early.** Which pull requests are still to be read is the `kind` of
their own observations (`pull-request.unread`, `.open`, `.settled`, `.done`, `.unreadable`), and the
checkpoint holds how far each list was read. A run ends after 500 records, which the host takes at most
in one answer, or begins no request after 40 seconds; the next goes on from there, also in the middle
of a long history. A look that is repeated finds the same and changes nothing, since every record has
an id made of the pull request or of the task. A pull request that has shipped and is read for the
first time costs three requests or more and up to nine records, so a run reads some 60 of them at most
and fewer when GitHub is slow: a factory with a thousand is caught up in four hours at the earliest.

**When GitHub says to wait** (`Retry-After`, or a limit that is used up), the run ends there and the
next runs ask nothing until then. A wait longer than a day is asked about again after a day. GitHub
may give that answer to the same request every time, so the next look begins with another repository,
and the pull request it was about is asked for again after all that is unread. A branch that could not
be asked for twice in a row is given up, and its settled pull requests are read one by one. A look
also begins with another repository when the last one used up its time on what cannot be read.

## When something cannot be read

| What happens | What it does |
| --- | --- |
| The credential is refused (401) | The first time it goes on: it writes the reason to the unknown values of each pull request it had still to read. From the second run on **the job fails**, so that the host tries it again and then pauses the plugin: only a person can help. Name another credential and enable the plugin again |
| The address does not answer | **It goes on.** The run ends with the reason written down, and the next begins with another repository. A machine that is offline for an hour must not need a person afterwards, which it would if the plugin were paused |
| A pull request, a branch or a repository is gone, or the credential may not see it | **It goes on** with the others and writes the reason down. It asks again at each look, after all that is unread |
| Any other error of GitHub | The same |

In each case what was known before stays as it was: no number falls. The reason stands with the tasks
behind a number on Metrics, and in `ofs plugin records example.pull-request-outcomes --factory <factory>`.

## Another forge

The plugin reads GitHub only. A pull request at another address is counted as opened, and the rest of
it is not known, with that reason. Another forge would have to supply what the class `GitHub` in
[`src/github.js`](src/github.js) has, and the form of its addresses in `placeOf` of
[`src/observations.js`](src/observations.js):

- the pull requests of a repository, the one changed last first, each with the time of the change;
- one pull request: its author, its target branch, whether it is open, when it was opened and closed,
  and when it was merged and as which commit;
- its reviews, each with its author, its time and whether it is a judgement or a comment;
- the commits of a branch between two times, and those it gained since a commit;
- how it says that the credential is refused, that something is not there, and how long to wait.

## What the interface lacks

Found while this was built. Nothing here reaches past the interface for it;
[`docs/plugins.md`](../../../docs/plugins.md#what-is-not-built-yet) lists them too.

- **A rate over a window of its own.** The share that was reverted is wanted over a rolling four
  weeks. The host draws every rate over seven days. The number over the last 30 days is the nearest.
- **More than one value for a task**, so that each pull request of a task is counted on its own day.
- **A record that is not shown.** What the plugin must remember of a pull request is an observation,
  so "was opened" is a row on the timeline too. The time of a request is kept as the time of a
  value that is not known yet, for the same reason.
- **Taking a record back.** A signal waits a day for this reason. A pull request that was abandoned and is opened again gets the row "was
  opened again", where the right thing is no row.
- **Being run again soon.** A job that has more to do waits its whole interval.
- **Saying why a job failed.** A job that throws ends the plugin, and what a plugin that holds a
  credential writes on its standard error is dropped, so `ofs plugin doctor` says only that it "ended
  with exit code 1". Here the reason stands in the values.
