/**
 * Has the memory of this process recorded (docs/telemetry.md): the runner's, and that of the control
 * room's server. It is off with the rest of the recording when `OFS_TELEMETRY` is `off`.
 */
import { ofsHome } from "../exec/home.js";
import type { ProcessKind } from "../telemetry/names.js";
import { Recorder } from "../telemetry/recorder.js";
import { packageVersion } from "./version.js";

/**
 * Looks at the memory of this process until the function it gives is called. `tell` hears once when
 * that cannot be recorded; the process goes on.
 */
export function sampleMemory(
  env: NodeJS.ProcessEnv,
  kind: ProcessKind,
  tell: (line: string) => void,
): () => void {
  if (env["OFS_TELEMETRY"] === "off") return () => undefined;
  const build = packageVersion();
  return Recorder.sample({ home: ofsHome(env), tell }, { kind, build });
}
