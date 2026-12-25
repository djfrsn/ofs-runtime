/**
 * Where the proof of a criterion is seen (docs/review.md): the `places` of a review's answer, each
 * a file of the repository and a line of it, and `shown: false` on a criterion that nothing shows
 * either way. Both are optional and never a reason to ask a reviewer again: what cannot be read,
 * or names no file of the repository, is left out.
 */
import { posix, win32 } from "node:path";
import { z } from "zod";

interface Place {
  /** Path from the repository's root, with `/`. */
  file: string;
  line: number;
}

/** What an answer per criterion may say beside its sentence. */
export interface CriterionProof {
  /** Absent when the answer names none that counts. */
  places?: Place[];
  /** Only on a criterion that is not met: nothing shows it either way, in contrast to one that fails. */
  shown?: false;
}

/** Whether a path from the repository's root names a file of it. */
export type IsFile = (file: string) => boolean;

const Written = z.object({ file: z.string(), line: z.int().min(1) });

/** The path from the repository's root, or undefined for one that leaves it or is no path. */
function insidePath(written: string): string | undefined {
  if (/\p{Cc}/u.test(written) || win32.isAbsolute(written)) return undefined;
  const file = posix.normalize(written.replaceAll("\\", "/"));
  return file === "." || file.split("/")[0] === ".." ? undefined : file;
}

/** The places and `shown` of an answer, as they are recorded and as every reader takes them. */
export function criterionProof(
  answer: { met: boolean; places?: unknown; shown?: unknown },
  isFile: IsFile = () => true,
): CriterionProof {
  const places: Place[] = [];
  for (const item of z.array(z.unknown()).safeParse(answer.places).data ?? []) {
    const written = Written.safeParse(item).data;
    const file = written && insidePath(written.file);
    if (written !== undefined && file !== undefined && isFile(file))
      places.push({ file, line: written.line });
  }
  const proof: CriterionProof = {};
  if (places.length > 0) proof.places = places;
  if (!answer.met && answer.shown === false) proof.shown = false;
  return proof;
}
