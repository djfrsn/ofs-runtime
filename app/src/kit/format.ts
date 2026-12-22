/** How the parts write a number and a time: always the same width for the same count of digits. */

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** `1,204.5 USD`; a percent sign stands at the number. */
export function numberText(value: number, unit?: string): string {
  const number = NUMBER.format(value);
  if (unit === undefined) return number;
  return unit === "%" ? `${number}%` : `${number} ${unit}`;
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
