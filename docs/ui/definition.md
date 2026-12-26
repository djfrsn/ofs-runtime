# Factory definition

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/definition/`](../../app/src/pages/definition).

The files one factory is defined by, at `/<factory>/definition`, built to the owner's board. It
only reads: the repository is the source of truth, and the files are edited in an editor.

Under the title, a line of chips: the factory's name (never a folder of this machine), the branch
its files are read from, whether they are valid and for which version of `ofs` ("Valid · ofs
0.2.4", or how many errors), how many warnings, and when the files were read. **Watching for
changes** is off: the page reads the files when it is opened and does not hear of a change to
them. **Open in editor** is off: the page runs in a browser and starts no program.

The sentence under the title names scorers and benchmarks only while experimental features are on; the
files that are there are listed either way.

Then the files beside the text of one:

- **The tree**: every file of the listing under its folders, the factory file first. The folders
  of benchmarks, prompts, skills, runners and webhooks are closed at first, with how many files
  each holds, unless one holds the open file. A click or Enter opens a folder or a file.
- **The file**: its name, how many lines it has, **Copy path** (the name in the factory's
  folder), and its text with line numbers. YAML and the head of a Markdown file have their keys,
  strings and comments told apart; that is done in the page, over text, and nothing in a file is
  ever markup. A long line scrolls in the box. The open file is named in the address
  (`?file=<name>`), so it can be sent to somebody; without one it is the factory file.
- **Diagnostics**: each finding of the factory's map with the file and the place in it that it
  names, and its code. One of them, `factory/behind`, says that the files are older than the ones on
  the remote branch: by how many commits and since when
  ([`config.md`](../config.md#when-the-checkout-is-behind)). Then what was counted without a finding (workers, stage prompts); scorer and benchmark files
  where there are any, and always while [experimental features](../ui.md#experimental-features) are on. **Go to
  line** is off: a finding names a place in a file as a pointer, not as a line.

A file the server refuses (too large, not text, no longer listed) says why in place of its text.
A factory without files, a folder that cannot be read, long names and a narrow window each have a
state on the workbench (`/workbench/shell?state=definition/<state>`).

## The file route

Two reads of `src/ui/server/api/files.ts`, both GET, both under the rules of the
[security model](../ui.md#security-model):

- `GET /api/factory/<id>/files` answers `{ now, factory: { id, name }, files: [{ name, kind,
  bytes }], maxBytes, problem? }`: the files the loader reads to build the factory (the factory
  file, workers, scorers, automations, runners, webhooks, benchmarks, skills) and the prompt files
  and review rules its blueprint names. A name is relative to the factory's folder, with `/` between its parts.
  `problem` says why when the folder cannot be read; `files` is then empty.
- `GET /api/factory/<id>/file?name=<name>` answers `{ now, name, kind, bytes, lines, text }`: the
  file as UTF-8 text, line ends as `\n`, a byte-order mark removed.

A request never composes a path. `name` is looked up in the listing by exact match, and only a
name found there reaches the disk, as the listing wrote it; `..`, an absolute path, another case,
a file of the folder that defines nothing and a symlink are the same `404 no such file`. A file
over `maxBytes` (262144) is a 413 and one that is not UTF-8 text a 415; an unknown factory is a
404 and any method but GET a 405. No answer names a folder of this machine
(`test/ui/no-paths.test.ts` walks both).

## What it brought to the kit

[`file-view`](../../app/src/kit/file-view.tsx) (section `file-view` of the workbench): the chips
over the files, the tree, the pane with its head, the text of a file with line numbers
(`CodeView`, over [`code-tokens`](../../app/src/kit/code-tokens.ts)), what is said in place of a
file, the note under the files, and the findings with what was counted. The Workers page uses the
pane and the text for a worker's file.
