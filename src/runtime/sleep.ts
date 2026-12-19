/** A pause: `done` settles when it ends; `wake` ends it early. */
interface Pause {
  done: Promise<void>;
  wake: () => void;
}

/** Waits `ms`, or less when `signal` aborts or `wake` is called. Leaves no listener behind. */
export function sleep(ms: number, signal?: AbortSignal): Pause {
  let finish: (() => void) | undefined;
  const done = new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    finish = end;
    if (signal?.aborted) end();
    else signal?.addEventListener("abort", end, { once: true });
  });
  return { done, wake: () => finish?.() };
}
