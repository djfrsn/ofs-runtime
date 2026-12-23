/** The times of the made-up visits: seconds from the moment the implement visit began. */
export const MINUTE = 60;

const BEGAN = Date.UTC(2026, 0, 15, 9, 46, 10);

/** That many seconds after the implement visit began; before it, with a number under zero. */
export const at = (seconds: number) =>
  new Date(BEGAN + seconds * 1000).toISOString();
