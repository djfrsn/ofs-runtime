import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

declare module "vitest" {
  interface ProvidedContext {
    testBuildRoot: string | undefined;
  }
}

export const BUILD_TIMEOUT = 120_000;

function claimBuild(dir: string): boolean {
  try {
    mkdirSync(dir);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST")
      return false;
    throw error;
  }
}

/** Only the worker that creates the directory writes it. Publish success after every write. */
export async function buildOnce(
  dir: string,
  build: () => void | Promise<void>,
): Promise<void> {
  const ready = `${dir}.ready`;
  const failed = `${dir}.failed`;
  if (claimBuild(dir)) {
    try {
      await build();
      writeFileSync(ready, "");
    } catch (error) {
      writeFileSync(failed, String(error));
      throw error;
    }
    return;
  }
  const deadline = Date.now() + BUILD_TIMEOUT;
  while (!existsSync(ready)) {
    if (existsSync(failed))
      throw new Error(`Shared build failed: ${readFileSync(failed, "utf8")}`);
    if (Date.now() >= deadline)
      throw new Error(`Shared build timed out: ${dir}`);
    await setTimeout(50);
  }
}
