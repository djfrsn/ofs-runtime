/**
 * Shared component references (§4.1): `warp/<name>@<selector>` for blueprints and
 * `warp/<roster>/<name>@<selector>` for workers.
 */
import { ResolveError } from "./errors.js";

export type ComponentKind = "blueprint" | "worker";

export interface ComponentRef {
  kind: ComponentKind;
  /** `core` for a blueprint, `core/task-worker` (roster/name) for a worker. */
  name: string;
  selector: string;
  /** As authored. */
  raw: string;
}

const NAME = "[a-z0-9][a-z0-9_-]*";
const BLUEPRINT_REF = new RegExp(`^warp/(${NAME})@([^@\\s][^@\\r\\n]*)$`);
const WORKER_REF = new RegExp(`^warp/(${NAME}/${NAME})@([^@\\s][^@\\r\\n]*)$`);
const WORKER_NAME = new RegExp(`^warp/(${NAME}/${NAME})$`);

export function isSharedWorkerRef(value: string): boolean {
  return WORKER_REF.test(value);
}

export function parseRef(raw: string, kind: ComponentKind): ComponentRef {
  const m = (kind === "blueprint" ? BLUEPRINT_REF : WORKER_REF).exec(raw);
  if (!m) {
    const form =
      kind === "blueprint"
        ? "warp/<name>@<selector>"
        : "warp/<roster>/<name>@<selector>";
    throw new ResolveError(
      "extends/invalid-component",
      `${JSON.stringify(raw)} is not a shared ${kind} reference (${form})`,
    );
  }
  return { kind, name: m[1]!, selector: m[2]!.trim(), raw };
}

/** The versionless name, e.g. `warp/core/task-worker`: the effective id of a directly staffed shared worker. */
export function sharedId(ref: ComponentRef): string {
  return `warp/${ref.name}`;
}

/** `warp/<roster>/<name>` without a selector (the key form of `workers` replacements). */
export function parseSharedWorkerName(value: string): string | undefined {
  return WORKER_NAME.exec(value)?.[1];
}
