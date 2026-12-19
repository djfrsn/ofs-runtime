/** Requests to the control room's own server (same origin only; the CSP allows nothing else). */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // keep the status line
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export interface TextPage {
  text: string;
  total: number;
  /** Offset of the next page, when there is more. */
  next?: number;
}

/** One page of a text (a blob or an inline text), as plain text. */
export async function getText(
  path: string,
  offset = 0,
  limit = 64 * 1024,
): Promise<TextPage> {
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(`${path}${sep}offset=${offset}&limit=${limit}`, {
    cache: "no-store",
  });
  if (!res.ok)
    throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  const text = await res.text();
  const total = Number(res.headers.get("X-Total-Size") ?? text.length);
  const nextHeader = res.headers.get("X-Next-Offset");
  const page: TextPage = { text, total };
  if (nextHeader !== null) page.next = Number(nextHeader);
  return page;
}

export const enc = encodeURIComponent;
