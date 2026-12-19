/**
 * Events for the list payload: every `TextRef` (`{ sha256, size, text? | blob? }`) is replaced by
 * a reference with a one-line preview of at most 160 characters, so prompts, replies and check
 * output are loaded on demand. Works on any JSON, so events of unknown types pass through.
 */
import type { EventView, TextRefView } from "../web/api-types.js";

const PREVIEW = 160;

function isTextRef(v: Record<string, unknown>): boolean {
  return (
    typeof v["sha256"] === "string" &&
    /^[0-9a-f]{64}$/.test(v["sha256"]) &&
    typeof v["size"] === "number" &&
    (typeof v["text"] === "string" || typeof v["blob"] === "string")
  );
}

function preview(v: Record<string, unknown>): string {
  const excerpt = v["excerpt"] as { head?: unknown } | undefined;
  const source =
    typeof v["text"] === "string"
      ? v["text"]
      : typeof excerpt?.head === "string"
        ? excerpt.head
        : "";
  const flat = source.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW ? `${flat.slice(0, PREVIEW - 1)}…` : flat;
}

export function slimValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(slimValue);
  if (typeof value !== "object" || value === null) return value;
  const obj = value as Record<string, unknown>;
  if (isTextRef(obj)) {
    const ref: TextRefView = {
      sha256: obj["sha256"] as string,
      size: obj["size"] as number,
      blob: typeof obj["blob"] === "string",
      preview: preview(obj),
      $text: true,
    };
    return ref;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = slimValue(v);
  return out;
}

/** Parses a stored event body and slims it. A body that is not a JSON object becomes an `unreadable` event. */
export function slimEvent(seq: number, type: string, body: string): EventView {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { id: `seq-${seq}`, seq, type, payload: { unreadable: true } };
  }
  const event = slimValue(parsed) as Record<string, unknown>;
  // The row's own sequence number and type are the store's; trust those over the body.
  return {
    ...event,
    seq,
    type,
    id: typeof event["id"] === "string" ? event["id"] : `seq-${seq}`,
  } as EventView;
}

/** The value at a dotted path (`payload.reply`, `payload.runs.0.output`) of a parsed event. */
export function valueAt(root: unknown, path: string): unknown {
  let at: unknown = root;
  for (const key of path.split(".")) {
    if (typeof at !== "object" || at === null) return undefined;
    if (!Object.prototype.hasOwnProperty.call(at, key)) return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
}
