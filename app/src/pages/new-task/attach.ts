/**
 * The files a person chose to give with a task: read here as text and sent with the request, so
 * the server opens no file a page names. The rules are the runtime's own
 * (`src/documents/types.ts`), said here so that a file it would refuse is not kept; the runtime
 * still decides.
 */

/** A document as the page holds it until the task is started. */
export interface Attached {
  /** Its name in the task: the file's, with what a document's name cannot have taken out. */
  readonly name: string;
  readonly content: string;
}

/** What the runtime takes as a document, by how the file's name ends. */
export const DOCUMENT_ENDINGS = [".html", ".htm", ".md", ".txt"];
const MIB = 1024 * 1024;
export const MOST_BYTES = 2 * MIB;
export const MOST_BYTES_TOGETHER = 8 * MIB;
/** Shorter than the runtime's 120, so a number fits after it. */
const LONGEST_STEM = 100;

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

const splitName = (file: string): readonly [string, string] => {
  const dot = file.lastIndexOf(".");
  return dot < 0 ? [file, ""] : [file.slice(0, dot), file.slice(dot)];
};

/** The name of a document for a file of any name: `My notes (2).md` is `My-notes-2.md`. */
export function documentName(file: string): string {
  const [stem, ending] = splitName(file);
  const plain = stem
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[^A-Za-z0-9._-]+/g, "-")
    .replaceAll(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")
    .slice(0, LONGEST_STEM);
  return `${plain === "" ? "document" : plain}${ending.toLowerCase()}`;
}

/** The name, with a number when another document of the task has it. */
function freeName(name: string, taken: readonly Attached[]): string {
  const has = (wanted: string) => taken.some((one) => one.name === wanted);
  const [stem, ending] = splitName(name);
  let free = name;
  for (let n = 2; has(free); n += 1) free = `${stem}-${n}${ending}`;
  return free;
}

/** What of a chosen file the page reads: `File`, or a test's stand-in. */
export type Chosen = Pick<File, "name" | "size" | "text">;

export interface Refused {
  /** The file as the person knows it. */
  readonly file: string;
  readonly reason: string;
}

/** Why a file is not kept, or undefined. */
function refusal(
  file: Chosen,
  content: string,
  have: readonly Attached[],
): string | undefined {
  const together = have.reduce((sum, one) => sum + bytesOf(one.content), 0);
  const size = bytesOf(content);
  if (size > MOST_BYTES)
    return `A document has at most ${MOST_BYTES / MIB} MiB.`;
  if (together + size > MOST_BYTES_TOGETHER)
    return `The documents of one task have at most ${MOST_BYTES_TOGETHER / MIB} MiB together.`;
  const name = documentName(file.name);
  if (have.some((one) => one.name === name && one.content === content))
    return "It is attached already.";
  return undefined;
}

/** The documents with the chosen files added, and each file that could not be, with the reason. */
export async function withFiles(
  have: readonly Attached[],
  files: readonly Chosen[],
): Promise<{
  readonly attached: readonly Attached[];
  readonly refused: readonly Refused[];
}> {
  const attached = [...have];
  const refused: Refused[] = [];
  const refuse = (file: Chosen, reason: string) =>
    refused.push({ file: file.name, reason });
  for (const file of files) {
    const ending = splitName(file.name)[1].toLowerCase();
    if (!DOCUMENT_ENDINGS.includes(ending)) {
      refuse(file, "A document is an .html, .htm, .md or .txt file.");
      continue;
    }
    // A file that is far too large is not read at all.
    if (file.size > MOST_BYTES) {
      refuse(file, `A document has at most ${MOST_BYTES / MIB} MiB.`);
      continue;
    }
    try {
      const content = await file.text();
      const reason = refusal(file, content, attached);
      if (reason === undefined)
        attached.push({
          name: freeName(documentName(file.name), attached),
          content,
        });
      else refuse(file, reason);
    } catch {
      refuse(file, "It could not be read.");
    }
  }
  return { attached, refused };
}
