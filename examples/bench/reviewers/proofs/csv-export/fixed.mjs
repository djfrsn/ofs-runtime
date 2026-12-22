/** Tables as text. A row is an object with a value per column. */

/** The columns the rows use, in the order they first appear. */
export function columnsOf(rows) {
  return [...new Set(rows.flatMap((row) => Object.keys(row)))];
}

/** One cell: quoted when its text needs it, empty for a missing value. */
function cell(value) {
  const text = value === undefined || value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The rows as CSV text: a line with the column names, then one line per row. */
export function toCsv(rows, columns) {
  const out = [columns.map((column) => cell(column)).join(',')];
  for (const row of rows) {
    out.push(columns.map((column) => cell(row[column])).join(','));
  }
  return out.map((line) => `${line}\n`).join('');
}
