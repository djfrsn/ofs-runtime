# release-please-factory: another release system in one line

This repository's own factory releases each tested commit of main with a command of its own
([`docs/releasing.md`](../../docs/releasing.md)). Here is the same automation and the same two stages with
[Release Please](https://github.com/googleapis/release-please) in place of that command. Any other
system fits the same way: write its command in the stage `release` of `factory.yaml`. It is run in a
worktree that is on the tested commit, and nothing of ours is run.

The folder stands in the repository as `factory/`. `release/tested.mjs` is a copy of ours; it finds the
commit and knows nothing of how a release is made.

## What Release Please does differently

It was not run against GitHub from this example: what follows is from
[its README](https://github.com/googleapis/release-please#readme) and
[its command line's document](https://github.com/googleapis/release-please/blob/main/docs/cli.md), read on
2026-12-26.

| | Ours | Release Please |
| --- | --- | --- |
| The version | On a commit beside main, a child of the tested one | In a release pull request, which somebody merges: **a commit on main** |
| What is released | The tested commit | The commit of that pull request. It is a new commit of main, so **it has to be tested too** before what is released is tested |
| What it looks at | The commit the worktree is on | The branch on GitHub as it is then (`--target-branch`), so its pull request can hold changes that landed after the tested commit |
| The number and the notes | From the plan files, `docs/upgrading/` and the titles as they are | From the titles: **`feat:` raises the middle number, `fix:` the last, `!` the first**. Changes with other titles start no release |
| Needs | git; GitHub only for the page | GitHub, and a token that may write there |

So one release takes two tested commits here: the first starts the task that opens or updates the release
pull request; after that was merged and tested, the next task tags it.

## To use it

- `gh` signed in on the machine that runs `ofs start`. The command hands its token to Release Please as
  an argument, which other programs of the same machine can read while it runs.
- `release-please-config.json` and `.release-please-manifest.json` in the repository
  (`npx release-please bootstrap` writes them), with tags of the form `v1.2.3`: `release/tested.mjs`
  knows a release by such a tag.
- `example/demo-app` replaced by your repository, in `factory.yaml` and in the automation.
