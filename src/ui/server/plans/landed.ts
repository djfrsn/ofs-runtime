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

export interface Landed {
  /** Each ticket with the pull requests of its commits, oldest first. */
  tickets: ReadonlyMap<string, ReadonlySet<number>>;
  pulls: ReadonlySet<number>;
  /** Where the repository's pull requests are, on the one forge whose addresses this knows. */
  address?: string;
}

export const NOTHING_LANDED: Landed = { tickets: new Map(), pulls: new Set() };

/** Hands on each line of what git writes, however it was cut on its way. */
function byLine(take: (line: string) => void): (chunk: Buffer) => boolean {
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
  /** The pull request of the commit whose lines are being read. */
  let pull: number | undefined;
  const take = (line: string) => {
    const begins = line.startsWith("\0");
    const text = begins ? line.slice(1) : line;
    if (begins) {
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
  };
  const args = [
    "log",
    "--reverse",
    "--no-color",
    "--no-show-signature",
    "--encoding=UTF-8",
    "--format=%x00%B",
    tip,
    "--",
  ];
  const io = { input: "", onData: byLine(take) };
  const code = await gitStream(folder, args, io, OFFLINE);
  if (code !== 0)
    throw new Error("git could not read the commits of the default branch");
  const origin = (await remotes(folder)).find((one) => one.remote === "origin");
  const found: Landed = { tickets, pulls };
  if (origin?.repo.forge === "github")
    found.address = `https://github.com/${origin.repo.owner}/${origin.repo.name}/pull`;
  return found;
}

export const pullAt = ({ address }: Landed, number: number): PlanPull =>
  address === undefined ? { number } : { number, url: `${address}/${number}` };
