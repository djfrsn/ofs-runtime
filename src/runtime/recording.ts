/**
 * Turns the recording of the runtime's operations on for the work a process does
 * (docs/telemetry.md): one run of a task, or the loop of the runner. Everything inside that calls
 * `telemetry` is then recorded in the store of this home, unless `OFS_TELEMETRY` is `off`.
 */
import type { SpanPlace } from "../telemetry/telemetry.js";
import type { Runtime } from "./runtime.js";

export async function recorded<T>(
  runtime: Runtime,
  place: SpanPlace,
  run: () => Promise<T>,
): Promise<T> {
  if (runtime.env["OFS_TELEMETRY"] === "off") return run();
  // Loaded here: a command that runs no task needs no recorder.
  const { Recorder } = await import("../telemetry/recorder.js");
  const tell = (line: string) => runtime.configFile.onNotice(line);
  return Recorder.record({ home: runtime.home, tell }, place, run);
}
