# Releasing

How a version of ofs-runtime is decided and made. The versions so far, and what was run for each,
are in [`status.md`](status.md).

## When

**When an item of the [roadmap](roadmap.md) is finished.** The release holds that item and
everything else that is on `main` by then. An unfinished item does not hold it back: the notes
leave it out, or say that it is early.

A fix does not wait for an item when a released version loses work, breaks an upgrade or has a
security fault. It is made on `main` and released as the next number; only the newest version is
supported.

A roadmap item has a name, not a version number. The number is chosen at the release.

## The number, below 1.0

- **The middle number rises** (0.3 to 0.4) when somebody who uses the runtime has to do something,
  or something they rely on behaves differently.
- **The last number rises** (0.3.0 to 0.3.1) for everything else, new features included.

| Part | Raises the middle number |
| --- | --- |
| Commands | A command, flag, default or exit code is removed or changed; a field of the JSON output is removed or renamed |
| `factory.yaml` | A valid file is refused or runs differently |
| Plugins | The version of the plugin interface changes, or a plugin that worked stops |
| Stored data | An old task cannot be read, a step by hand is needed, or the version before can no longer open the home |

A renamed command that keeps its old name as an alias does not raise it; removing the alias does.

## Before a release

- `ci` and `browser` are green on the same commit of `main`. The browser suite is not a required
  check, so look at it.
- The version is installed from a fresh clone, and over the last release on a home that release made.
- No open issue is known to block it.

## The steps

A person says yes to the merge, to the tag and to the release page. The rest can be prepared.

1. On a branch from the newest `main`: the version in `package.json`, `package-lock.json`,
   `plugin/.claude-plugin/plugin.json` and `clientInfo` in `src/harness/acp-client.ts`; the status
   line of the README; a row and a section in `status.md`; then
   `node scripts/number-decisions.mjs`, once. The numbering moves files, so run
   `npx vitest run test/docs.test.ts` and mend the links it names.
2. A pull request, and the merge queue. The numbering touches many files and conflicts with what
   lands meanwhile: when it does, start again from the new `main` instead of merging by hand.
3. When both workflows are green on the merged commit, an annotated tag on it: `v0.4.0`.
4. An install from the tag, fresh and as an upgrade.
5. The release page on GitHub, with the notes: what is new, what changed, what to do to upgrade
   and the known limits, for somebody who uses a factory.
6. The commit and the test counts in the table of `status.md`.
