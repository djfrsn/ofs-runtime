# ofs integration for Claude Code

Hand work to your software factory (a factory written in the Open Factory Spec and run by
[ofs-runtime](https://github.com/gigabrain-os/ofs-runtime)) from Claude Code, and ask what it is doing
or what is waiting for you. The integration adds the `ofs` MCP server (start or rename a task, read tasks,
gates and logs) and a skill that teaches Claude how to use it.

Claude can start tasks, rename them and read state. It cannot answer a gate, cancel or retry a task, write
to a running one, or register a factory: you do those in your own terminal (`ofs answer`,
`ofs cancel`, `ofs retry`, `ofs say`, `ofs accept`, `ofs register`). All but `ofs register` can also
be given to a delegate you declare ([docs/cli.md](https://github.com/gigabrain-os/ofs-runtime/blob/main/docs/cli.md#who-can-answer-a-gate)).

Install in Claude Code:

```text
/plugin install ofs --marketplace gigabrain-os/ofs-runtime
```

Prerequisite: the `ofs` command on your `PATH` (in a clone of the repository: `npm ci && npm link`,
or `npm install -g .`). Install, tools and evals: [docs/mcp.md](https://github.com/gigabrain-os/ofs-runtime/blob/main/docs/mcp.md).
