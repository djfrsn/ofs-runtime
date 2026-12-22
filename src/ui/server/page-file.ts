/** Reads one file of a built page: a regular file inside the page's folder, of a served kind. */
import { readFileSync, realpathSync, statSync } from "node:fs";
import { extname, join, sep } from "node:path";
import { HttpError } from "./http.js";

/** The content type of each kind of file a server serves, by extension; no other kind is served. */
export type ServedKinds = ReadonlyMap<string, string>;

export const PAGE_KINDS: ServedKinds = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

/** The file `rel` of `webRoot` and its content type; 404 for anything else, a link out included. */
export function readPageFile(webRoot: string, rel: string, kinds: ServedKinds) {
  let file: string;
  try {
    const root = realpathSync(webRoot);
    file = realpathSync(join(root, rel));
    if (!file.startsWith(root + sep) || !statSync(file).isFile())
      throw new Error("outside");
  } catch {
    throw new HttpError(404, "not found");
  }
  const type = kinds.get(extname(file));
  if (type === undefined) throw new HttpError(404, "not found");
  return { type, body: readFileSync(file) };
}
