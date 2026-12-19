/** Waits `ms`, or less when `signal` aborts or `wake` is called. Leaves no listener behind. */
export function sleep(
  ms: number,
  signal?: AbortSignal,
): { done: Promise<void>; wake: () => void } {
  let wake: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    wake = finish;
    if (signal?.aborted) finish();
    else signal?.addEventListener("abort", finish, { once: true });
  });
  return { done, wake };
}
