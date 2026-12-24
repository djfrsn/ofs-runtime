/** Who did something to a task, as every page says it: the server's fields, in the same words everywhere. */

export interface Who {
  /** `human`, `agent`, `delegate` or `runtime`; a name in an older log. */
  readonly by: string;
  /** The delegate that did it, and the person it acted for where that was recorded. */
  readonly delegate?: string | undefined;
  readonly for?: string | undefined;
  readonly actor?: { readonly kind: string; readonly name: string } | undefined;
}

/** What kind of doer it was, and its name in words: `sam`, `foreman-bot for sam`, `the factory`. */
export interface Doer {
  readonly kind: "person" | "delegate" | "agent" | "runtime";
  readonly words: string;
}

const UNNAMED = new Map([
  ["human", "a person"],
  ["delegate", "a delegate"],
  ["agent", "an agent"],
]);

export function doerOf(who: Who): Doer {
  const { by, actor } = who;
  if (by === "runtime" || actor?.kind === "runtime")
    return { kind: "runtime", words: "the factory" };
  const name = who.delegate ?? actor?.name ?? by;
  const words = UNNAMED.get(name) ?? name;
  if (who.delegate !== undefined || actor?.kind === "delegate")
    return {
      kind: "delegate",
      words: who.for === undefined ? words : `${words} for ${who.for}`,
    };
  const agent = by === "agent" || actor?.kind === "agent";
  return { kind: agent ? "agent" : "person", words };
}
