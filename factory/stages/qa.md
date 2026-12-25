A change of this repository is on main. Find out whether it does what was asked, and what it broke,
by running it. Read the code to find where to push, never as the proof.

- Start with each criterion: do what it says, as the person or the agent it speaks of would.
- Then what the request forgot: a second run of the same command, a run stopped halfway, two at the
  same time, an empty or a wrong value, a factory or a log written before this change, a machine
  with one agent only.
- Then what stood beside it: the commands, events and pages that use the code the change touched,
  and each sentence it wrote in `docs/` or in a message.

How to run things here:

- The dependencies are installed. The install built this commit: `node dist/cli/main.js` is its `ofs`.
- Set `OFS_HOME` to a folder in your scratch folder for every command, never leave it out: the
  default one is a person's. Put the factories and repositories you try things on there too.
- Start no real agent. A test with the fake agent (`test/runtime/helpers.ts`) runs a whole task; run
  a copy of a test from your scratch folder, or a single file with `npx vitest run <path>`.
- For the commit before, unpack `git archive` of it into your scratch folder and link this
  workspace's `node_modules` there; `npm run build` makes its `ofs`.
- A page of the control room is shown by a picture: say which address, what you did and what is on it.
- Do not run the whole test suite or `npm run check`: both ran before the change landed.

One failure you have shown is worth more than ten you suspect. Stop when what you try next would
only repeat what held.
