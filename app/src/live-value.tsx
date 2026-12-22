/** The newest event of any factory, kept current by the server's event stream (`/api/live`). */
import { useEffect, useState } from "react";
import { z } from "zod";

/** What this page needs of an `EventSource`; a test gives a plain `EventTarget` with `close`. */
export type OpenStream = () => EventTarget & { close(): void };

/** One `append` message of the stream (`LiveAppend` in src/ui/server/api-types.ts). */
const Append = z.object({ taskId: z.string(), type: z.string() });

/** The event a message names, or `undefined` for one this page cannot read. */
function readAppend(event: Event): z.infer<typeof Append> | undefined {
  if (!(event instanceof MessageEvent)) return undefined;
  try {
    return Append.parse(JSON.parse(String(event.data)));
  } catch {
    return undefined;
  }
}

export function LiveValue(props: { readonly openStream: OpenStream }) {
  const { openStream } = props;
  const [state, setState] = useState("connecting");
  const [newest, setNewest] = useState("none since this page was opened");
  useEffect(() => {
    const stream = openStream();
    stream.addEventListener("hello", () => setState("live"));
    stream.addEventListener("error", () => setState("not live, retrying"));
    stream.addEventListener("append", (event) => {
      const append = readAppend(event);
      if (append !== undefined) setNewest(`${append.type} in ${append.taskId}`);
    });
    return () => stream.close();
  }, [openStream]);
  return (
    <dl>
      <dt>Event stream</dt>
      <dd>{state}</dd>
      <dt>Newest event</dt>
      <dd>
        <span role="status">{newest}</span>
      </dd>
    </dl>
  );
}
