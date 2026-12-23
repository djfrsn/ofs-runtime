/** This package's version, for a message or a record that names the installed runtime. */
import { readFileSync } from "node:fs";
import { z } from "zod";

/** The part of `package.json` that is read. */
const PackageVersion = z.object({ version: z.string() });

/** The version in `package.json`: two folders up, in the source tree and in the built package. */
export function packageVersion(): string {
  try {
    const pkg = PackageVersion.safeParse(
      JSON.parse(
        readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
      ),
    );
    if (pkg.success) return pkg.data.version;
  } catch {
    // fall through
  }
  return "0.0.0";
}
