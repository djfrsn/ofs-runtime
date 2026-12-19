/**
 * Requests to the control room's own server: GET only, same origin only (the page's
 * Content-Security-Policy allows nothing else). Every response is parsed by its schema before
 * any view sees it.
 */
import type { z } from "zod";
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

/** GETs a path and parses its JSON with the schema; a refusal or a mismatch is an ApiError. */
export async function getParsed<T>(
  fetcher: Fetcher,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const response = await fetcher(path);
  if (!response.ok) {
    throw new ApiError(response.status, await errorMessage(response));
  }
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
