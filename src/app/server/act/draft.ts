/**
 * A factory file drafted on the page (docs/design/ui-transition.md, section 11.10): the body of
 * `POST /api/act/draft/check` and of `POST /api/act/draft/publish` is the fields of a new scorer.
 * The file is built here from them, at the one path the format gives it, by the builder the page
 * previews with; no request names a path or carries a file. A check validates a copy of the
 * factory with the file and changes nothing. Publishing is a person's act alone: the runtime
 * commits the file on a branch of its own and opens a pull request, and never merges.
 */
import type { Acts } from "../../act.js";
import {
  type DraftBody,
  type DraftChecked,
  type DraftPublished,
  scorerFile,
} from "../../act-draft.js";
import { RegistryError } from "../../../registry/registry.js";
import {
  checkDraft,
  DraftError,
  type DraftFile,
  DraftInvalidError,
  publishDraft,
} from "../../../runtime/draft.js";
import { HumanOnlyError } from "../../../runtime/human.js";
import { openRuntime } from "../../../runtime/runtime.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** What says the same of a factory's files from a terminal. */
const validateCommand = shell(["ofs", "validate", "<the factory's folder>"]);

const firstLine = (text: string) => text.split("\n", 1)[0] ?? "";

function fileOf({ scorer }: DraftBody): DraftFile {
  return {
    ...scorerFile(scorer),
    title: `Add the scorer ${scorer.slug}`,
    branch: `ofs/draft-scorer-${scorer.slug}`,
  };
}

function refusalOf(error: unknown, home: string): ActRefused {
  if (error instanceof ActRefused) return error;
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof HumanOnlyError)
    return new ActRefused(403, said, validateCommand);
  // The first line alone: the lines after it list every factory with its folder.
  if (error instanceof RegistryError)
    return new ActRefused(404, firstLine(said), validateCommand);
  if (error instanceof DraftInvalidError)
    return new ActRefused(422, said, validateCommand);
  if (error instanceof DraftError)
    return new ActRefused(409, said, validateCommand);
  return new ActRefused(
    500,
    "the draft could not be handled; validate the factory's folder in a terminal",
    validateCommand,
  );
}

/** Validates the factory of `body` with its drafted scorer. Anyone the control room acts as may. */
export async function checkDraftFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: DraftBody,
): Promise<DraftChecked> {
  if (acts.kind === "none")
    throw new ActRefused(403, acts.reason, validateCommand);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const file = fileOf(body);
    const { exists, diagnostics } = await checkDraft(
      runtime,
      body.factory,
      file,
    );
    return {
      path: file.path,
      exists,
      // As publishing judges it: the whole factory, with the file, has no error.
      valid: !exists && !diagnostics.some((d) => d.severity === "error"),
      diagnostics: diagnostics.map((d) => ({
        severity: d.severity,
        code: d.code,
        message: pathless(d.message, runtime.home),
        ...(d.file !== undefined && { file: d.file }),
        ...(d.pointer !== undefined && { pointer: d.pointer }),
        before: d.before,
      })),
    };
  } catch (error) {
    throw refusalOf(error, runtime.home);
  } finally {
    await runtime.close();
  }
}

/** Why a delegate may not publish. */
const personOnly = (name: string) =>
  `only a person publishes a factory file, and this control room acts as the delegate ${JSON.stringify(name)}`;

/** Publishes the drafted scorer of `body` as `acts`: a branch, a commit, a push, a pull request. */
export async function publishDraftFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: DraftBody,
): Promise<DraftPublished> {
  if (acts.kind === "none")
    throw new ActRefused(403, acts.reason, validateCommand);
  if (acts.kind === "delegate")
    throw new ActRefused(403, personOnly(acts.name), validateCommand);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const file = fileOf(body);
    const published = await publishDraft(runtime, body.factory, file, {
      channel: "control-room",
      interactive: false,
      name: acts.name,
    });
    return {
      path: file.path,
      ...published,
      ...(published.note !== undefined && {
        note: pathless(published.note, runtime.home),
      }),
    };
  } catch (error) {
    throw refusalOf(error, runtime.home);
  } finally {
    await runtime.close();
  }
}
