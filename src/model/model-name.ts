/**
 * The everyday name of a model, made from its id: `claude-sonnet-5-5` is "Sonnet 5.5" and
 * `gpt-5.6-luna` is "GPT-5.6 Luna". The one rule for it, of the server and of the page
 * (`app/src/kit/model-name.ts`). A Gemini model is called by its kind alone: `gemini-4-carbon` is
 * "Gemini Carbon". An id it does not know stays as it is: one
 * of a family that is not named here, and a short name an agent gives itself (`opus`), which does
 * not say a version.
 */

const capital = (word: string) =>
  word.slice(0, 1).toUpperCase() + word.slice(1);

/** Who serves a model may stand before its id, and the day it was made after it. */
const CLAUDE =
  /^(?:anthropic\/)?claude-(fable|haiku|opus|sonnet)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;
const GPT = /^(?:openai\/)?gpt-(\d+(?:\.\d+)?)(?:-(astra|luna|sol|terra))?$/;
const GEMINI =
  /^(?:google\/)?gemini-(?:\d+(?:\.\d+)?-)?(carbon|helium|hydrogen|neon)$/;
const KIMI = /^(?:[\w.-]+\/)*kimi-(k\d+(?:\.\d+)?)$/;

export function modelName(id: string): string {
  const [, family, major, minor] = CLAUDE.exec(id) ?? [];
  if (family !== undefined && major !== undefined)
    return `${capital(family)} ${major}${minor === undefined ? "" : `.${minor}`}`;
  const [, version, kind] = GPT.exec(id) ?? [];
  if (version !== undefined)
    return `GPT-${version}${kind === undefined ? "" : ` ${capital(kind)}`}`;
  const [, element] = GEMINI.exec(id) ?? [];
  if (element !== undefined) return `Gemini ${capital(element)}`;
  const [, kimi] = KIMI.exec(id) ?? [];
  return kimi === undefined ? id : `Kimi ${capital(kimi)}`;
}
