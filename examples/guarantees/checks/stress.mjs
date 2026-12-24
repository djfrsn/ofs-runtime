// A stress scenario: far more than a day's work at once, and every result still well-formed.
import { slug } from "../slug.mjs";

for (let n = 0; n < 100_000; n += 1) {
  const address = slug(`  Title -- number ${n}: "é" & more `);
  if (address !== `title-number-${n}-e-more`) {
    console.error(`title ${n} gave "${address}"`);
    process.exit(1);
  }
}
