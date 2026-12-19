/**
 * Events for the list payload: every `TextRef` (`{ sha256, size, text? | blob? }`) is replaced by
 * a reference with a one-line preview of at most 160 characters, so prompts, replies and check
 * output are loaded on demand. Works on any JSON, so events of unknown types pass through.
 */
import { z } from "zod";
import type { EventView, TextRefView } from "../web/api-types.js";

const PREVIEW = 160;

/** A value `JSON.parse` returns. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | JsonObject;
interface JsonObject {
  [key: string]: JsonValue;
}

/** JSON with every `TextRef` in it reduced to a `TextRefView`. */
type SlimValue =
  | string
  | number
  | boolean
  | null
  | SlimValue[]
  | SlimObject
  | TextRefView;
interface SlimObject {
  [key: string]: SlimValue;
}

/** A text that may be absent, or hold something that is not a text: either way, no text. */
const optionalText = z.string().optional().catch(undefined);

/**
 * A `TextRef`: a SHA-256 of 64 lowercase hex characters, a size, and the text inline or the name
 * of the blob that holds it. `JSON.parse` reads a size too large for a double as Infinity; it is
 * still a size.
 */
const textRef = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    size: z.union([z.number(), z.literal(Infinity), z.literal(-Infinity)]),
    text: optionalText,
    blob: optionalText,
    excerpt: z.object({ head: optionalText }).optional().catch(undefined),
  })
  .refine((ref) => ref.text !== undefined || ref.blob !== undefined);

type TextRef = z.infer<typeof textRef>;

function preview(ref: TextRef): string {
  const source = ref.text ?? ref.excerpt?.head ?? "";
  const flat = source.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW ? `${flat.slice(0, PREVIEW - 1)}…` : flat;
}

/** An object of parsed JSON: not an array, not null, not a string, number or boolean. */
function isJsonObject(value: JsonValue): value is JsonObject {
  return value instanceof Object && !Array.isArray(value);
}

function slimObject(obj: JsonObject): SlimObject | TextRefView {
  // Only an object with a `sha256` can be a reference; the others are not parsed for one.
  const ref = obj["sha256"] === undefined ? undefined : textRef.safeParse(obj);
  if (ref?.success) {
    return {
      sha256: ref.data.sha256,
      size: ref.data.size,
      blob: ref.data.blob !== undefined,
      preview: preview(ref.data),
      $text: true,
    };
  }
  const out: SlimObject = {};
  for (const [k, v] of Object.entries(obj)) out[k] = slimValue(v);
  return out;
}

function slimValue(value: JsonValue): SlimValue {
  if (Array.isArray(value)) return value.map(slimValue);
  return isJsonObject(value) ? slimObject(value) : value;
}

/** The id an event body names, when it names one as a string. */
const eventId = z.object({ id: z.string() });

/** Parses a stored event body and slims it. A body that is not a JSON object becomes an `unreadable` event. */
export function slimEvent(seq: number, type: string, body: string): EventView {
  let parsed: JsonValue | undefined;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = undefined;
  }
  if (parsed === undefined || !isJsonObject(parsed)) {
    return { id: `seq-${seq}`, seq, type, payload: { unreadable: true } };
  }
  const event = slimObject(parsed);
  const named = eventId.safeParse(event);
  // The row's own sequence number and type are the store's; trust those over the body.
  return {
    ...event,
    seq,
    type,
    id: named.success ? named.data.id : `seq-${seq}`,
  };
}

/** The value at a dotted path (`payload.reply`, `payload.runs.0.output`) of a parsed event. */
export function valueAt(root: JsonValue, path: string): JsonValue | undefined {
  let at: JsonValue = root;
  for (const key of path.split(".")) {
    if (Array.isArray(at)) {
      if (key === "length") at = at.length;
      else if (Object.hasOwn(at, key)) at = at[Number(key)] ?? null;
      else return undefined;
    } else if (isJsonObject(at) && Object.hasOwn(at, key)) {
      at = at[key] ?? null;
    } else return undefined;
  }
  return at;
}
