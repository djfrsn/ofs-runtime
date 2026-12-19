/**
 * Requests to the control room's own server: GET only, same origin only (the page's
 * Content-Security-Policy allows nothing else, and a path that could leave the origin is refused
 * before it is asked). Every JSON response is parsed by its schema before any view sees it; a
 * text response is text, with its two size headers read as digits only.
 */
import { z } from "zod";
import { errorBodySchema } from "./schemas.ts";

/** How the page asks the server for a path. `fetch` in the browser; a fake in tests. */
export type Fetcher = (path: string) => Promise<Response>;

export const browserFetcher: Fetcher = (path) =>
  fetch(path, { headers: { Accept: "application/json" }, cache: "no-store" });

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * A path on this page's own server: it starts with one `/`, and holds no `\` and no control
 * character, so nothing reads it as another host (`//host`, `/\host`) or as another scheme.
 */
export function isSameOriginPath(path: string): boolean {
  return (
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !Array.from(path).some(isControl)
  );
}

function isControl(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < 0x20 || code === 0x7f;
}

async function errorMessage(response: Response): Promise<string> {
  const statusLine = `${response.status} ${response.statusText}`.trim();
  try {
    const body: unknown = await response.json();
    const parsed = errorBodySchema.safeParse(body);
    return parsed.success ? parsed.data.error : statusLine;
  } catch {
    return statusLine;
  }
}

/** GETs a same-origin path; a path that is not one, or a refusal, is an ApiError. */
async function request(fetcher: Fetcher, path: string): Promise<Response> {
  if (!isSameOriginPath(path)) {
    throw new ApiError(0, `This page reads its own server only, not ${path}`);
  }
  const response = await fetcher(path);
  if (!response.ok) {
    throw new ApiError(response.status, await errorMessage(response));
  }
  return response;
}

/** GETs a path and parses its JSON with the schema; a refusal or a mismatch is an ApiError. */
export async function getParsed<T>(
  fetcher: Fetcher,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const response = await request(fetcher, path);
  const body: unknown = await response.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue === undefined ? "" : ` at ${issue.path.join(".")}`;
    throw new ApiError(
      response.status,
      `The server's answer for ${path} is not in the form this page reads${where}: ${issue?.message ?? "unknown difference"}`,
    );
  }
  return parsed.data;
}

/** A plain-text answer (a prompt, a reply, a check's output), a page of it at a time. */
export interface TextAnswer {
  readonly text: string;
  /** The whole text's size in bytes (`X-Total-Size`); null when the server did not say. */
  readonly totalSize: number | null;
  /** Where the next page starts (`X-Next-Offset`); null when this page is the last. */
  readonly nextOffset: number | null;
}

/** A byte count in a header: digits only. An absent or odd header is null, never 0. */
const byteCount = z.string().regex(/^\d+$/).transform(Number);

function header(response: Response, name: string): number | null {
  const parsed = byteCount.safeParse(response.headers.get(name));
  return parsed.success ? parsed.data : null;
}

/** GETs a path as text, with its size headers; a refusal is an ApiError with the server's words. */
export async function getText(
  fetcher: Fetcher,
  path: string,
): Promise<TextAnswer> {
  const response = await request(fetcher, path);
  return {
    text: await response.text(),
    totalSize: header(response, "X-Total-Size"),
    nextOffset: header(response, "X-Next-Offset"),
  };
}

/** What a request on demand settles to: the answer, or why there is none, as a value to show. */
export type Fetched<T> =
  | { readonly kind: "ready"; readonly data: T }
  | {
      readonly kind: "failed";
      readonly message: string;
      /** The HTTP status; 0 when the server was not reached or the path was refused. */
      readonly status: number;
    };

/** Settles a request: an error becomes a `failed` value, never a rejection. */
export async function settle<T>(pending: Promise<T>): Promise<Fetched<T>> {
  try {
    return { kind: "ready", data: await pending };
  } catch (error) {
    return {
      kind: "failed",
      message: error instanceof Error ? error.message : String(error),
      status: error instanceof ApiError ? error.status : 0,
    };
  }
}
