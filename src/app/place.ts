/**
 * Where a link leads: a web address outside, or a path inside the control room. The page's kit
 * (`app/src/kit/place.ts`) and the schema of a view (`view.ts`) follow this one rule, so this module
 * imports nothing.
 */
export type Place =
  | { readonly kind: "outside"; readonly url: string }
  | { readonly kind: "inside"; readonly path: string };

/** Stands for the control room's own origin while a path is read. No request is made to it. */
const HERE = "http://control-room.invalid";

/**
 * The address to link to, or `undefined` for one that is not followed: outside anything but `http`
 * and `https`, inside anything that would leave the control room (`//elsewhere`).
 */
export function addressOf(place: Place): string | undefined {
  if (place.kind === "outside") {
    if (!URL.canParse(place.url)) return undefined;
    const url = new URL(place.url);
    return /^https?:$/.test(url.protocol) ? url.href : undefined;
  }
  if (!place.path.startsWith("/") || !URL.canParse(place.path, HERE))
    return undefined;
  const url = new URL(place.path, HERE);
  const path = `${url.pathname}${url.search}${url.hash}`;
  return url.origin === HERE && !path.startsWith("//") ? path : undefined;
}
