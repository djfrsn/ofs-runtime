# Releasing

Every version of this repository whose tests are all green on main is released by itself. Nobody starts
a release, and main waits for none. What each version holds is in its notes; [`status.md`](status.md) has
the versions that were made by hand. How a release is then put to work is in [`deploying.md`](deploying.md).

## When

The automation [`releases`](../factory/automations/releases/automation.md) of this repository's own
factory looks every ten minutes for [the newest tested commit](delivery.md#after-the-merge): the newest
one of main whose Linux, Windows and browser runs are green. It starts one task for that commit, once,
and the task has two stages, both commands:

| Stage | What it does |
| --- | --- |
| `tested` | Puts the task's worktree on the commit. It ends the task instead when a release holds the commit already, or when the commit is from before these scripts were on main |
| `release` | Releases the commit the worktree is on |

- Changes that were tested together are one release. A commit whose run failed is never released; the next
  green one is, with everything before it.
- One task at a time: a commit that is tested meanwhile waits, and when an even newer one is tested by
  then, that one is released and the one that waited is part of it.
- Only `ofs start` looks. A look needs `gh` signed in on the machine; without it nothing is listed, and the
  control room's history of the polls says why. Let one machine have the automation on.

The runtime has no part in releasing. It reads one thing: the stage `release` ends with `result: released`, the
`version` and the `commit`, and from that a factory with a mark a person gives knows
[which version waits for them](execution.md#marking-a-version-done).

**To turn it off,** write `enabled: false` in the automation. When it is on again, the next release holds
what landed meanwhile.

## What a release holds

The tested commit and nothing after it. The version is written in files, so the tag stands on a commit of
its own. Its parent is the tested commit, and it changes these lines and nothing else:

- `package.json`, and the two lines of the package itself in `package-lock.json`;
- `plugin/.claude-plugin/plugin.json`;
- the status line of the README.

The release compares the two commits before it tags, and tags nothing when anything else differs. No
branch gets that commit. So the files on main go on saying the version they said, and the tags are what
says which version is the last. To compare a release yourself: `git diff v0.3.1^ v0.3.1`.

## The version a build says

`npm run build`, which `npm ci` and `npm pack` run too, works the version out from the release tags of the
checkout and writes it into the build, `dist/app/release.json` (`scripts/build-release.mjs`). `ofs --version`,
`ofs status` and the control room say that one:

| Built from | Says |
| --- | --- |
| The tag of a release, or the tested commit it stands on | `0.4.2` |
| A commit after it | `0.4.2+3`: three commits ahead of 0.4.2, the newest release that the commit holds |
| Files without git, or a checkout without the tags | What `package.json` says: the release's version in the files of a release, an older one in those of main |

- An installed package keeps the version of its build and needs no git. So `npm pack` in a checkout and
  `npm install -g` of the tarball gives an `ofs` that says it. The file name of the tarball has the version of
  `package.json`.
- Fetch the tags before you build (`git fetch --tags origin`). A build knows the releases its checkout has, and
  a pull of main may not bring the newest: its tag stands beside main. Then the build counts from an older one,
  as in `0.3.0+202`.
- Changes that are not committed do not show in the version.

## The number

| Part | Rises |
| --- | --- |
| The last (0.3.1 to 0.3.2) | With every release |
| The middle (0.3.2 to 0.4.0) | When an entry of [the plan files](#the-plan-files) is met for the first time, or a merged change [says that people have to do something](#when-people-have-to-do-something) |
| The first (0.4.0 to 1.0.0) | By a person |

A person makes a release with a number of their choice in a checkout whose dependencies are installed
(`npm ci`, which also builds), on a tested commit that has no release yet:

```sh
git checkout --detach <the commit>
node factory/release/release.mjs --number 1.0.0
```

The number has to be above the last one. The next releases count on from it. The command does not ask
whether the commit was tested.

### When people have to do something

A change after which people who use the runtime have to do something adds one file,
`docs/upgrading/<a word for the change>.md`, that tells them what: plain sentences, no heading. The
reviewer sees it in the change. It raises the middle number, and the notes repeat its text under "What to
do". Only a file that was added since the last release counts; correcting an old one does not.

| Part | A change that asks people to do something |
| --- | --- |
| Commands | A command, flag, default or exit code is removed or changed; a field of the JSON output is removed or renamed |
| `factory.yaml` | A valid file is refused or runs differently |
| Plugins | The version of the plugin interface changes, or a plugin that worked stops |
| Stored data | An old task cannot be read, a step by hand is needed, or the version before can no longer open the home |

A renamed command that keeps its old name as an alias asks for nothing; removing the alias does.

### The plan files

`plans/*.yaml` on the branch `plans` hold what is planned, in the form that
[`ui.md`](ui.md) describes under "The plans of a factory". They are read from the remote. An entry
under `releases:` with `raises: middle` is met when all it needs is there:

```yaml
releases:
- needs: [task-page, qa]   # groups, or keys of tasks
  when: tested
  raises: middle
```

- A task is there when a commit has the line `Ticket: <key>`, when every pull request under its `landed`
  is there, or when the file says `done` or `dropped`. A group is there when all its tasks are.
- With `when: tested` the commit that is released has to hold them. With `when: merged` it is enough that
  main does.
- The first release after an entry is met raises the middle number, once, however many entries are met.
  Each entry gets a line `Plan-Entry: <id>` in the notes, which are the text of the tag, and is never
  counted again. The id is the name of the plan and what the entry needs: `qa-task-page/qa+task-page`.
- A task that joins a group later waits for the next entry. Write that as a second entry; one with the
  same needs has the id with `#2` behind it. So leave an entry that was released as it is and where it is:
  with other needs it is another entry. One that has `released: 0.4.0` in the file is never counted.
- An entry with `raises: first` or `raises: last` changes no number.
- A file that cannot be read is named in the output of the stage, and its entries count once it can be.

The files are read by the code that reads them for the control room, `src/ui/server/plans/`, so a release
and the tab Plans agree as long as the tab shows the files. Once [the queue](queue.md#reading-it) holds a
task the tab reads that; a release goes on reading the files, because the queue is on one machine and has
no part in the repository. `factory/release/plans.mjs` is all of the release that names that code.

## The notes

They are made from the commits since the last release, without a model:

- **What is new**: the goal of each plan whose entry was met, and the changes whose ticket is a task of a
  plan, by the task's title;
- **What changed**: every other change, by the title of its pull request;
- **What to do**: the texts of `docs/upgrading/`, or "Nothing."

Below stand the tested commit and the entries that were counted. The notes are the text of the tag. The
task has them as a document, `release-notes.md`, and the command writes the same file to
`test-output/release-notes.md`. Where the remote `origin` is on github.com, a release page is made with
them as well, with `gh`. Without GitHub the tag and the file are the release.

## A release that fails halfway

The push of the tag is what makes a release, and the remote takes it whole or not at all.

- **Cut off before it:** there is no release. The next run makes it from the start.
- **Cut off after it:** the next run finds the tag of its commit, makes no other, and makes the page when it
  is missing. The page is asked for with `--verify-tag`, so there is none without its tag.

A stage that was cut off with its runner is run again by the next one. When the remote or the forge does
not answer or refuses something, the command is run again every minute for an hour; then the task fails with
the reason. It fails at once where waiting does not help, as when `gh` is missing or not signed in.
`ofs retry <task>` goes on with it after that was mended. When nobody does, the
next tested commit gets a release that holds this one's changes.

## Another release system

The command of the stage `release` in [`factory/factory.yaml`](../factory/factory.yaml) is one line. Write
yours in its place: it runs in a worktree that is on the tested commit, and nothing of
`factory/release/release.mjs` runs. Take out the stage's `documents` too when yours writes no
`test-output/release-notes.md`. The stage before it knows a release by a tag `v1.2.3` on main, or on a
commit whose parent is on main.

[`examples/release-please-factory`](../examples/release-please-factory/README.md) is the same factory with
Release Please. It differs in two things that matter: it makes a release commit on main, which has to be
tested too, and it reads the titles of the changes, which have to begin with `feat:` or `fix:`.

**Without GitHub** two things change. What follows `list` in the automation is the command that names the
newest tested commit; put your own there, one that prints the commit's full id. And the release is a tag
and a file, by itself.

`factory/release/release.mjs` is made for this repository: the files that hold the version are a list in
it, and it needs a first tag to count from.
