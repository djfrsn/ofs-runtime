/**
 * What the control room gives a person to paste to their agent. Agents write tasks and the page has
 * no field for one, so these are the ways to have something written. Each ends
 * where the person goes on typing.
 */

interface Named {
  /** The factory's name. */
  readonly factory: string;
}

interface TaskNamed extends Named {
  readonly key: string;
  readonly title: string;
  /** The name of the draft it is in; none for one that is queued. */
  readonly draft: string | undefined;
}

const taskWords = ({ factory, key, title, draft }: TaskNamed) =>
  `the task ${key}, "${title}", in the ${draft === undefined ? "queue" : `draft "${draft}"`} of the factory "${factory}"`;

export const PROMPTS = {
  newDraft: ({ factory }: Named) =>
    `Plan work for the factory "${factory}" as a draft. Ask me what I want to build, then write the tasks into a new draft with \`ofs queue draft\`. Each task needs a request and acceptance criteria. Don't commit it; I'll do that in the app. What I want to build:`,
  continueDraft: ({ factory, draft }: Named & { readonly draft: string }) =>
    `Continue the draft "${draft}" of the factory "${factory}". Read it with \`ofs queue draft show\`, ask me what is unclear, then change it with \`ofs queue\`. Each task needs a request and acceptance criteria. Don't commit it; I'll do that in the app. What I want to change:`,
  changeTask: (task: TaskNamed) =>
    `Change ${taskWords(task)}. Read it with \`ofs queue show\`, ask me what is unclear, then change it with \`ofs queue set\`. What I want to change:`,
  writeTask: (task: TaskNamed) =>
    `Write the request and the acceptance criteria of ${taskWords(task)}. Read it with \`ofs queue show\`, ask me what is unclear, then write them with \`ofs queue set\`. What I want to add:`,
};

/** What the notice says to do with a prompt that was copied. */
export const NEXT = {
  build: "Paste it to your agent, then add what you want to build",
  change: "Paste it to your agent, then add what you want to change",
  add: "Paste it to your agent, then add what you have in mind",
};
