/** The everyday name of a model, by the server's own rule. */
import { modelName } from "../../../src/model/model-name.ts";

export { modelName };

/** A line of words cut where an id of a model may begin or end; put together again it is the same. */
export const modelParts = (words: string) => [
  ...words.matchAll(/[\s,;:()]+|[^\s,;:()]+/g),
];

/** A line of words with each model in it called by its everyday name: for a line that has its ids in its title. */
export const modelWords = (words: string): string =>
  modelParts(words)
    .map(([part]) => modelName(part))
    .join("");
