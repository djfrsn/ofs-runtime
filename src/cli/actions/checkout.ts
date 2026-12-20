/** The work of `ofs checkout`; `src/cli/commands/checkout.ts` declares the command. */
import { resolve } from "node:path";
import { mapCheckout } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json } from "../shared.js";

export interface CheckoutFlags {
  json?: boolean;
}

export async function checkoutAction(
  context: CliContext,
  key: string,
  dir: string,
  opts: CheckoutFlags,
): Promise<void> {
  const { io, setExitCode, options } = context;
  try {
    const result = await mapCheckout(
      key,
      resolve(options.cwd ?? process.cwd(), dir),
      { env: options.env ?? process.env },
    );
    if (opts.json) {
      json(io, result);
    } else {
      io.stdout(`${result.key} -> ${result.path}\n`);
      for (const w of result.warnings) io.stdout(`  warning: ${w}\n`);
    }
    setExitCode(EXIT.ok);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    setExitCode(reportError(io, error));
  }
}
