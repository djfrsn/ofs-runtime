/** The map of a factory, with a warning when its files are older than the remote branch's. */
import type { RegisteredFactory } from "../../registry/config.js";
import { behindText, sourceBehind } from "../../registry/source-behind.js";
import type { FactoryMapResponse } from "./api-types.js";
import type { UiContext } from "./context.js";
import { factoryMap } from "./factory-map.js";

/** The map as the API gives it: also a factory that does not load may be old. */
export async function currentMap(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<FactoryMapResponse> {
  const [map, behind] = await Promise.all([
    factoryMap(ctx, entry),
    sourceBehind(entry),
  ]);
  if (behind === undefined) return map;
  const old = {
    code: "factory/behind",
    severity: "warning" as const,
    message: behindText(behind),
  };
  return { ...map, diagnostics: [...map.diagnostics, old] };
}
