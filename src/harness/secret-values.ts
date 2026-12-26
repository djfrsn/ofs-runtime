/**
 * Values that are secret by the name they stand behind, as `aws_secret_access_key = x` or
 * `"password": "x"` (docs/harness.md, "What came back"): they have no form to be known by. A value
 * that reads as code (a type, a variable, a call) is none, so that a source file keeps its text.
 */

const NAME =
  "(?:secret[ _-]?(?:access[ _-]?)?key|private[ _-]?key|client[ _-]?secret|passw(?:or)?d|passphrase)";
const IS = "[ \\t]*(?::=|:(?!:)|=(?![=~>]))[ \\t]*";

/** In quotes, which are escaped ones where the text is a string of JSON itself. */
const QUOTED = new RegExp(
  `(${NAME}(?:\\\\*["'])?(?:${IS}|[ \\t]*=>[ \\t]*))(?<quote>\\\\*["'\`])(?!<credential)(?:(?!\\k<quote>)(?:\\\\.|[^\\\\\\n]))+\\k<quote>`,
  "gi",
);
/** Behind a name in quotes, as a number in JSON. */
const IN_JSON = new RegExp(`(${NAME}(\\\\*["'])${IS})([^\\s,}\\]]+)`, "gi");
/** Of any words, on a line that has nothing but the name before it, as in a settings file. */
const LINE = new RegExp(
  `(${NAME}[ \\t]*(?::|=(?![=~>]))[ \\t]+(?<=^[^\\n"'\`{}()[\\],;?&=]{0,300}[:=][ \\t]+))(\\S[^\\n]*)`,
  "gim",
);
const RUN = new RegExp(`(${NAME}${IS})(\\S+)`, "gi");

const NO_VALUE: readonly RegExp[] = [
  // What was replaced already, a placeholder, an empty text.
  /^\\*["'`]?</,
  /^(\\*["'`])\1[,;)}\]]*$/,
  /^(?:string|number|boolean|bool|str|null|undefined|none|nil|true|false|any|unknown)[,;:)}\]|>]*$/i,
  // A variable, an object, a block that follows, a member of a common object, a call.
  /^\$(?:\w+|\{.*)[,;)]*$/,
  /^[{[](?:$|["'{}[\],\\]|\.\.\.|[\w$]+[?:,}\]])/,
  /^[(|>][+-]?$/,
  /^(?:process|os|import|req|request|this|self|config|options|opts|params|props|args|env)[.[]/,
  /^[A-Za-z_][\w.]*\(/,
];

/** `password: KeyObject;`, `this.password = password;`: a name in code, where a settings file has no such end. */
const NAME_IN_CODE = /^[A-Za-z_$]+[;,]$/;

function isValue(value: string, before: string): boolean {
  const [first = ""] = value.split(/\s/, 1);
  if (/[ \t]$/.test(before) && NAME_IN_CODE.test(first)) return false;
  return !NO_VALUE.some((form) => form.test(first));
}

const MARK = "<credential>";
const unlessCode = (whole: string, name: string, value: string): string =>
  isValue(value, name) ? name + MARK : whole;

const inText = (text: string): string =>
  text
    .replace(QUOTED, `$1$<quote>${MARK}$<quote>`)
    .replace(IN_JSON, (whole, name: string, quote: string, value: string) =>
      isValue(value, "") ? name + quote + MARK + quote : whole,
    )
    .replace(LINE, unlessCode)
    .replace(RUN, unlessCode);

/** A text of JSON, and a member whose name says that its text or number is a secret. */
const JSON_TEXT = /"(?:\\.|[^"\\])*"/g;
const MEMBER = new RegExp(
  `("(?:\\\\.|[^"\\\\])*${NAME}"\\s*:\\s*)(?:"(?!<credential)(?:\\\\.|[^"\\\\])+"|-?\\d[\\d.eE+-]*)`,
  "gi",
);

function isJson(text: string): boolean {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Each text in it by itself, as it reads without its escapes: a value ends where its text does. */
const inJsonTexts = (json: string): string =>
  json
    .replace(JSON_TEXT, (literal) => {
      const text = String(JSON.parse(literal));
      const kept = withoutNamedValues(text);
      return kept === text ? literal : JSON.stringify(kept);
    })
    .replace(MEMBER, `$1"${MARK}"`);

const ANY_NAME = new RegExp(NAME, "i");

/** The text with the value of every name that says it is a secret replaced; JSON, or a line of it, stays JSON. */
export function withoutNamedValues(text: string): string {
  if (!ANY_NAME.test(text)) return text;
  if (isJson(text)) return inJsonTexts(text);
  if (!/^\s*[[{].*[\]}]\s*$/m.test(text)) return inText(text);
  // Lines of JSON among others: what stands between them is one text.
  const out: string[] = [];
  let plain: string[] = [];
  const endPlain = () => {
    if (plain.length > 0) out.push(inText(plain.join("\n")));
    plain = [];
  };
  for (const line of text.split("\n"))
    if (isJson(line)) {
      endPlain();
      out.push(inJsonTexts(line));
    } else plain.push(line);
  endPlain();
  return out.join("\n");
}
