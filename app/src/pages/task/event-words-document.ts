/** The words of the events of a task's documents. */
import {
  type Say,
  failed,
  list,
  num,
  plain,
  quiet,
  sizeText,
  str,
} from "./event-parts.ts";

export const SAYS_DOCUMENT = {
  "document.attached": (p) =>
    plain(
      "file",
      "Document ",
      { code: str(p["name"]) ?? "" },
      " attached",
      ...quiet(
        num(p["version"]) === undefined
          ? undefined
          : `version ${num(p["version"])}`,
        str(p["kind"]),
        num(p["size"]) === undefined
          ? undefined
          : sizeText(num(p["size"]) ?? 0),
      ),
    ),
  "document.not_found": (p) =>
    plain(
      "file",
      "Listed as a document and not there",
      ...quiet(list(p["paths"]).map(String).join(", ")),
    ),
  "document.refused": (p) =>
    failed(
      "warning",
      { fail: "Document not attached" },
      " ",
      { code: str(p["path"]) ?? "" },
      ...quiet(str(p["reason"])),
    ),
  "document.not_written": (p) =>
    failed(
      "warning",
      { fail: "Document not written for the agent" },
      " ",
      { code: str(p["name"]) ?? "" },
      ...quiet(str(p["reason"])),
    ),
} satisfies Readonly<Record<string, Say>>;
