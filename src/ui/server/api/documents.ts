/**
 * `GET /api/task/<id>/document/<name>?version=n`: one document attached to a task, as its own
 * document under its own policy, the way the evidence sheet is served. With `download=1` it is
 * sent to be saved under its name.
 *
 * A document is a page written by a person or by an agent, never part of the control room's own
 * page. In a frame of the page its inline scripts run, in a `sandbox` that gives it no origin,
 * nothing over the network and no form submission (docs/decisions/document-scripts.md); asked for
 * in any other way it gets `sandbox` with no allowances and no script. Markdown and plain text
 * are served as text, never rendered as HTML here.
 *
 * The name never reaches the file system: the task's own `document.attached` events say which
 * document it is, and the text is read from the blob of that event's sha256. So a document of
 * another task cannot be read through this task's address, and a name that is not a plain file
 * name is a 400 before anything at all is read.
 */
import { DOCUMENT_NAME } from "../../../documents/types.js";
import { documentContent, storedDocument } from "../../../documents/log.js";
import { askedByFrame, HttpError, sendDocument } from "../http.js";
import type { Route } from "../routes.js";
import { findTask } from "./task.js";

/** The name from the address: a usage error when it is not one, before anything is read. */
export function nameOf(raw: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "the document name is not valid in an address");
  }
  if (!DOCUMENT_NAME.test(decoded))
    throw new HttpError(
      400,
      "a document name is a plain file name of letters, digits, `.`, `_` and `-`",
    );
  return decoded;
}

/** `?version=n`, or undefined for the newest version. */
function versionOf(url: URL): number | undefined {
  const raw = url.searchParams.get("version");
  if (raw === null || raw === "") return undefined;
  if (!/^[1-9][0-9]{0,8}$/.test(raw))
    throw new HttpError(400, "version must be a version number of 1 or more");
  return Number(raw);
}

export const routes: Route[] = [
  {
    // `.+`, not `[^/]+`: the whole rest of the path is the name, so a name holding slashes is
    // refused by the name's own rule with 400 and a message, not by matching nothing
    // (decision 271).
    pattern: /^\/api\/task\/(?<task>[^/]+)\/document\/(?<name>.+)$/,
    handle: ({ ctx, params, res, url }) => {
      const name = nameOf(params["name"] ?? "");
      const version = versionOf(url);
      const { store, task } = findTask(ctx, params["task"] ?? "");
      const found = storedDocument(store, task.id, name, version);
      if (!found)
        throw new HttpError(
          404,
          version === undefined
            ? "this task has no document of that name"
            : "this task has no document of that name with that version",
        );
      let text: string;
      try {
        text = documentContent(store, found);
      } catch {
        throw new HttpError(
          404,
          "the text of this document is not in the factory's store",
        );
      }
      sendDocument(res, found.kind, text, {
        framed: askedByFrame(res.req),
        saveAs: url.searchParams.get("download") === "1" ? name : undefined,
      });
      return undefined;
    },
  },
];
