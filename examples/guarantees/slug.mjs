/** The application: turns a title into the part of an address that names it. */
export function slug(title) {
  // TODO: letters outside the Latin alphabet are dropped.
  return title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
