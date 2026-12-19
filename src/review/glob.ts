/**
 * A small glob matcher for risk rules (no dependency, the same on every Node version).
 *
 * - `**` matches any number of path segments, `*` any characters except `/`, `?` one character
 *   except `/`, `{a,b}` either alternative.
 * - A pattern without `/` matches a file name at any depth (`*.sql` matches `db/x.sql`), as in
 *   `.gitignore`. A pattern with `/` matches the whole path from the repository root.
 * - Paths use `/` separators and are relative to the repository root.
 */

function escape(ch: string): string {
  return /[.+^$()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}

export function globToRegExp(pattern: string): RegExp {
  const p = pattern.includes("/")
    ? pattern.replace(/^\/+/, "")
    : `**/${pattern}`;
  let out = "";
  let braces = 0;
  for (let i = 0; i < p.length; i += 1) {
    const ch = p[i] as string;
    if (ch === "*") {
      if (p[i + 1] === "*") {
        // `**/` at the start of a segment: zero or more whole segments. Elsewhere: anything.
        if ((i === 0 || p[i - 1] === "/") && p[i + 2] === "/") {
          out += "(?:[^/]*/)*";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else if (ch === "{") {
      braces += 1;
      out += "(?:";
    } else if (ch === "}" && braces > 0) {
      braces -= 1;
      out += ")";
    } else if (ch === "," && braces > 0) {
      out += "|";
    } else {
      out += escape(ch);
    }
  }
  out += ")".repeat(braces);
  return new RegExp(`^${out}$`);
}

export function matchesGlob(path: string, pattern: string): boolean {
  return globToRegExp(pattern).test(path.replace(/^\.\//, ""));
}

export function matchesAny(
  path: string,
  patterns: readonly string[],
): string | undefined {
  return patterns.find((p) => matchesGlob(path, p));
}
