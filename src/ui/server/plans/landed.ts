/**
 * What the commits of the default branch say of planned work: the tickets they name, in a line
 * `Ticket: <key>`, and the pull requests they came by, as the forge ends the subject of a squashed
 * commit (`… (#12)`) or begins that of a merge.
 */
import { gitStream, remotes } from "../../../registry/git.js";
import { OFFLINE } from "./read.js";
import type { PlanPull } from "./types.js";

const TICKET = /^Ticket: (\S+)\s*$/;
const PULL = /\(#(\d{1,9})\)\s*$|^Merge pull request #(\d{1,9}) /;

/** A commit that names a ticket. */
export interface Naming {
  commit: string;
  /** Clock ms of the commit. */
  at: number;
}

export interface Landed {
  /** Each ticket with the pull requests of its commits, oldest first. */
  tickets: ReadonlyMap<string, ReadonlySet<number>>;
  pulls: ReadonlySet<number>;
  /** The newest commit that names each ticket. */
  named: ReadonlyMap<string, Naming>;
  /** Where the repository's pull requests are, on the one forge whose addresses this knows. */
  address?: string;
}

export const NOTHING_LANDED: Landed = {
  tickets: new Map(),
  pulls: new Set(),
  named: new Map(),
};

/** What `git log --format` writes before the subject of a commit, for `commitIn`. */
export const HEAD_FORMAT = "%x00%H %ct ";
const HEAD = /^\0(?<commit>\S+) (?<at>\d+) (?<subject>.*)$/s;

/** The commit that begins with this line; undefined for any other line. */
export function commitIn(
  line: string,
): (Naming & { subject: string }) | undefined {
  const { commit, at, subject } = HEAD.exec(line)?.groups ?? {};
  if (commit === undefined || subject === undefined) return undefined;
  return { commit, at: Number(at) * 1000, subject };
}

/** Hands on each line of what git writes, however it was cut on its way. */
export function byLine(
  take: (line: string) => void,
): (chunk: Buffer) => boolean {
  const decoder = new TextDecoder();
  let rest = "";
  return (chunk) => {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    // git ends each message with a line end of its own, so nothing is left when it is done.
    rest = lines.pop() ?? "";
    for (const line of lines) take(line);
    return true;
  };
}

export async function readLanded(folder: string, tip: string): Promise<Landed> {
  const tickets = new Map<string, Set<number>>();
  const pulls = new Set<number>();
  const newest = new Map<string, Naming>();
  /** The commit whose lines are being read, and its pull request. */
  let of: Naming | undefined;
  let pull: number | undefined;
  const take = (line: string) => {
    const begun = commitIn(line);
    const text = begun?.subject ?? line;
    if (begun !== undefined) {
      of = { commit: begun.commit, at: begun.at };
      const [, squashed, merged] = PULL.exec(text) ?? [];
      const number = squashed ?? merged;
      pull = number === undefined ? undefined : Number(number);
      if (pull !== undefined) pulls.add(pull);
    }
    const key = TICKET.exec(text)?.[1];
    if (key === undefined) return;
    const named = tickets.get(key) ?? new Set();
    if (pull !== undefined) named.add(pull);
    tickets.set(key, named);
    if (of !== undefined) newest.set(key, of);
  };
  const args = [
    "log",
    "--reverse",
    "--no-color",
    "--no-show-signature",
    "--encoding=UTF-8",
    `--format=${HEAD_FORMAT}%B`,
    tip,
    "--",
  ];
  const io = { input: "", onData: byLine(take) };
  const code = await gitStream(folder, args, io, OFFLINE);
  if (code !== 0)
    throw new Error("git could not read the commits of the default branch");
  const origin = (await remotes(folder)).find((one) => one.remote === "origin");
  const found: Landed = { tickets, pulls, named: newest };
  if (origin?.repo.forge === "github")
    found.address = `https://github.com/${origin.repo.owner}/${origin.repo.name}/pull`;
  return found;
}

export const pullAt = ({ address }: Landed, number: number): PlanPull =>
  address === undefined ? { number } : { number, url: `${address}/${number}` };
