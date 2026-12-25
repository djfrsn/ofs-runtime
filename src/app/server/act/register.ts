/**
 * Registers a factory for the page: the body of `POST /api/act/register` is the folder a person
 * typed, and it goes through the function `ofs register` calls (`registerFactory`). A person's act
 * alone: a delegate and an agent get nothing here, though the command line lets an agent register.
 * Registering changes nothing about where a factory is read from: for one that is registered that
 * is an act of its own, which the settings page asks about first (`settings.ts`).
 */
import type { Acts } from "../../act.js";
import type { RegisterBody, Registered } from "../../setup.js";
import { ofsHome, withEnvFile } from "../../../exec/home.js";
import { RegistryError, registerFactory } from "../../../registry/registry.js";
import { ActRefused, shell } from "./refused.js";
import { folderOf, sayTyped, type Typed } from "./typed-folder.js";

/** What is wrong in a factory's files, at most this many lines of it. */
const MOST_PROBLEMS = 20;

export const PERSON_ONLY = (what: string, acts: Acts) =>
  acts.kind === "none"
    ? acts.reason
    : `only a person may ${what} from the control room, and this one acts as the delegate ${JSON.stringify(acts.name)}: run the command in your own terminal`;

const SOURCE_CHANGE =
  "registering this folder would change where its factory is read from, which registering here does not do: run the command in your own terminal";

/** The errors of a factory's files, as the page may say them. */
export const problemsOf = ({ diagnostics }: RegistryError, at: Typed) =>
  diagnostics
    .filter(({ severity }) => severity === "error")
    .slice(0, MOST_PROBLEMS)
    .map(({ message, file }) =>
      sayTyped(file === undefined ? message : `${file}: ${message}`, at),
    );

function refusalOf(error: unknown, command: string, at: Typed): ActRefused {
  if (error instanceof ActRefused) return error;
  if (error instanceof RegistryError)
    return new ActRefused(
      422,
      sayTyped(error.message, at),
      command,
      problemsOf(error, at),
    );
  return new ActRefused(
    500,
    "the factory could not be registered; the command says why in a terminal",
    command,
  );
}

/** Registers the factory in the folder of `body` as the person `acts` is. */
export async function registerFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: RegisterBody,
): Promise<Registered> {
  const command = shell(["ofs", "register", body.path]);
  if (acts.kind !== "person")
    throw new ActRefused(403, PERSON_ONLY("register a factory", acts), command);
  const folder = folderOf(body.path, command);
  const within = withEnvFile(env);
  const at: Typed = { typed: body.path, folder, home: ofsHome(within) };
  try {
    const result = await registerFactory(folder, {
      env: within,
      confirmSourceChange: () => {
        throw new ActRefused(409, SOURCE_CHANGE, command);
      },
    });
    return {
      factory: { id: result.factory.id, name: result.factory.name },
      created: result.created,
      repositories: result.repositories.map(({ repo, checkout }) => ({
        repository: repo,
        mapped: checkout !== undefined,
      })),
      notes: result.warnings.map((warning) => sayTyped(warning, at)),
    };
  } catch (error) {
    throw refusalOf(error, command, at);
  }
}
