/**
 * The addresses of the first-run pages, which are outside the frame: `/setup`, where a factory is
 * registered, and `/setup/<factory>/<step>` for the steps after it. No factory's id is `setup`
 * (an id ends in a hash of its folder), so the name stands for nothing else.
 */
export const SETUP = "/setup";

export const STEPS = ["repositories", "blueprint", "ready"] as const;
export type Step = (typeof STEPS)[number];

export type SetupPlace =
  | { readonly kind: "create" }
  | { readonly kind: "step"; readonly factory: string; readonly step: Step }
  | { readonly kind: "unknown" };

export const stepAddress = (factory: string, step: Step) =>
  `${SETUP}/${encodeURIComponent(factory)}/${step}`;

function decoded(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** Whether a path is one of these pages, and so not the frame's. */
export const isSetup = (path: string) =>
  path === SETUP || path.startsWith(`${SETUP}/`);

export function readSetup(address: string): SetupPlace {
  const path = address.replace(/[?#].*$/s, "").replace(/\/$/, "");
  if (path === SETUP) return { kind: "create" };
  const [, , factory, name, more] = path.split("/");
  const step = STEPS.find((one) => one === name);
  if (factory === undefined || step === undefined || more !== undefined)
    return { kind: "unknown" };
  return { kind: "step", factory: decoded(factory), step };
}
