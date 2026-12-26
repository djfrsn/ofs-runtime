/** How the parts write a number and a time: always the same width for the same count of digits. */

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** `1,204.5 USD`; a percent sign stands at the number. */
export function numberText(value: number, unit?: string): string {
  const number = NUMBER.format(value);
  if (unit === undefined) return number;
  return unit === "%" ? `${number}%` : `${number} ${unit}`;
}

const MONEY = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** `$1,204.50`: money, in dollars, always has its two decimals. */
export const moneyText = (value: number) => `$${MONEY.format(value)}`;

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** `$4.86`, and from a hundred dollars on `$505`: money among measures, as the design writes it. */
export const moneyOf = (usd: number) =>
  `$${(Math.abs(usd) >= 100 ? WHOLE : MONEY).format(usd)}`;

const MILLION = 1_000_000;

/** `12.57m`, `128k`, `140`: a count of tokens. What rounds to a million is one, not `1000k`. */
export function tokensText(count: number): string {
  if (count >= MILLION - 500) return `${(count / MILLION).toFixed(2)}m`;
  return count >= 1000 ? `${Math.round(count / 1000)}k` : String(count);
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How long before `now` a time was: `12m`, `3h`, `yesterday` for a day and less than two, `5d`; a
 * text that is no time, as it was given.
 */
export function agoText(at: string, now: string): string {
  const passed = Date.parse(now) - Date.parse(at);
  if (Number.isNaN(passed)) return at;
  if (passed < MINUTE) return "now";
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)}m`;
  if (passed < DAY) return `${Math.floor(passed / HOUR)}h`;
  if (passed < 2 * DAY) return "yesterday";
  return `${numberText(Math.floor(passed / DAY))}d`;
}

/** `1.4h`, and under an hour `38m`: the time of agents, as the design writes it. */
export function hoursText(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))}m`;
  return `${(Math.round((ms / HOUR) * 10) / 10).toFixed(1)}h`;
}

const PARTS: readonly (readonly [number, string])[] = [
  [DAY, "d"],
  [HOUR, "h"],
  [MINUTE, "m"],
  [SECOND, "s"],
];

/** `51s`, `48m`, `3h 10m`, `2d 4h`: the two largest parts, the smaller left out at 0. */
export function durationText(ms: number): string {
  const first = PARTS.findIndex(([size]) => ms >= size);
  if (first < 0) return "under 1s";
  const [[size, word] = [SECOND, "s"], next] = PARTS.slice(first, first + 2);
  const whole = Math.floor(ms / size);
  const rest =
    next === undefined ? 0 : Math.floor((ms - whole * size) / next[0]);
  const head = `${numberText(whole)}${word}`;
  return rest === 0 || next === undefined ? head : `${head} ${rest}${next[1]}`;
}

/** `2h 10m 3s`, `4m 0s`, `22s`: every part, so that times beside each other can be added up. */
export function spentText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = `${whole % 60}s`;
  if (hours > 0) return `${numberText(hours)}h ${minutes}m ${rest}`;
  return minutes > 0 ? `${minutes}m ${rest}` : rest;
}

const two = (part: number) => String(part).padStart(2, "0");

/** `18s`, `1m 02s`, `1h 04m`: how long something took; its last part always takes the same room. */
export function tookText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60)
    return `${Math.floor(minutes / 60)}h ${two(minutes % 60)}m`;
  return minutes > 0 ? `${minutes}m ${two(seconds % 60)}s` : `${seconds}s`;
}

/** `2026-12-22 14:05:09` where the reader is; a text that is no time, as it was given. */
export function timeText(at: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  const day = [time.getFullYear(), time.getMonth() + 1, time.getDate()];
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()];
  return `${day.map(two).join("-")} ${clock.map(two).join(":")}`;
}
