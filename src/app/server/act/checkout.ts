/**
 * Maps a repository to its checkout for the page: the body of `POST /api/act/checkout` is the
 * repository and the folder a person typed, and it goes through the function `ofs checkout` calls
 * (`mapCheckout`). A person's act alone, as registering is (`register.ts`).
 */
import type { Acts } from "../../act.js";
import type { CheckedOut, CheckoutBody } from "../../setup.js";
import { ofsHome, withEnvFile } from "../../../exec/home.js";
import { RegistryError, mapCheckout } from "../../../registry/registry.js";
import { ActRefused, shell } from "./refused.js";
import { PERSON_ONLY } from "./register.js";
import { folderOf, sayTyped, type Typed } from "./typed-folder.js";

/** Said for the top of the work tree the typed folder is in, which is recorded in its place. */
const TOP = "the top folder of its work tree";

/** Maps the repository of `body` to the folder of `body` as the person `acts` is. */
export async function mapFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: CheckoutBody,
): Promise<CheckedOut> {
  const command = shell(["ofs", "checkout", body.repository, body.path]);
  if (acts.kind !== "person")
    throw new ActRefused(
      403,
      PERSON_ONLY("map a repository to a folder", acts),
      command,
    );
  const folder = folderOf(body.path, command);
  const within = withEnvFile(env);
  const at: Typed = { typed: body.path, folder, home: ofsHome(within) };
  try {
    const mapped = await mapCheckout(body.repository, folder, { env: within });
    const known: Typed = { ...at, known: [[mapped.path, TOP]] };
    return {
      repository: mapped.key,
      notes: mapped.warnings.map((warning) => sayTyped(warning, known)),
    };
  } catch (error) {
    if (error instanceof RegistryError)
      throw new ActRefused(422, sayTyped(error.message, at), command);
    throw new ActRefused(
      500,
      "the repository could not be mapped; the command says why in a terminal",
      command,
    );
  }
}
