/**
 * The environment the gate's tools run in: this repository's own `node_modules/.bin` comes first
 * on the path, so `node quality/ratchet.ts` finds the same pinned tools as `npm run pins` does.
 */
import { delimiter, join } from "node:path";

export function toolEnvironment(): NodeJS.ProcessEnv {
  const bin = join(process.cwd(), "node_modules", ".bin");
  const path = process.env["PATH"] ?? "";
  return { ...process.env, PATH: `${bin}${delimiter}${path}` };
}
