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

/** `1,204.50`: money without its currency, for where that already stands beside it. */
export const amountText = (value: number) => MONEY.format(value);

/** `1,204.50 USD`: money always has its two decimals. */
export const moneyText = (value: number) => `${amountText(value)} USD`;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long before `now` a time was: `12 min`, `3 h`, `2 d`; a text that is no time, as it was given. */
export function agoText(at: string, now: string): string {
  const passed = Date.parse(now) - Date.parse(at);
  if (Number.isNaN(passed)) return at;
  if (passed < MINUTE) return "now";
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)} min`;
  if (passed < DAY) return `${Math.floor(passed / HOUR)} h`;
  return `${numberText(Math.floor(passed / DAY))} d`;
}

const two = (part: number) => String(part).padStart(2, "0");

/** `2026-12-22 14:05:09` where the reader is; a text that is no time, as it was given. */
export function timeText(at: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  const day = [time.getFullYear(), time.getMonth() + 1, time.getDate()];
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()];
  return `${day.map(two).join("-")} ${clock.map(two).join(":")}`;
}
