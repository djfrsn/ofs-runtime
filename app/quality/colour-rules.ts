/**
 * Colours come from the tokens (docs/design/language.md): outside `styles/tokens/` no stylesheet
 * and no component writes a colour as a value or names a primitive, so a theme that sets the
 * colour tokens reaches every colour of the page. `source-rules.ts` runs this over the sources.
 */

const HEX = /(?<![\w&])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])/i
  .source;
const FUNCTION =
  /(?<![\w.-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/.source;
const RAW = new RegExp(`${HEX}|${FUNCTION}`, "i");

/** The colours CSS has a word for. `transparent` and `currentcolor` name no colour of their own. */
const NAMES =
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan
darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen
darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
whitesmoke yellow yellowgreen`
    .split(/\s+/)
    .join("|");

/** In a stylesheet: the word as a value, and not as a part of a name or a class. */
const NAMED_IN_CSS = new RegExp(`(?<![\\w.#-])(?:${NAMES})(?![\\w-])`, "i");

/** In a component: a string that is the word, or one that holds it and is given to a colour. */
const NAMED_IN_CODE = new RegExp(
  `["'\`](?:${NAMES})["'\`]|(?:colou?r|fill|stroke|background|border|outline|shadow)\\w*\\s*[=:]\\s*\\{?\\s*["'\`][^"'\`]*(?<![\\w-])(?:${NAMES})(?![\\w-])`,
  "i",
);

const blank = (comment: string) => comment.replaceAll(/[^\n]/g, " ");

/** The text without its comments, and in a stylesheet without its strings; every line stays. */
function withoutComments(text: string, css: boolean): string {
  return css
    ? text
        .replaceAll(/\/\*[\s\S]*?\*\//g, blank)
        .replaceAll(/"[^"\n]*"|'[^'\n]*'/g, blank)
    : text
        .replaceAll(/(?<![^\s{(,])\/\*[\s\S]*?\*\//g, blank)
        .replaceAll(/(?<!\S)\/\/.*$/gm, blank);
}

/** The custom properties a stylesheet declares. */
export function declaredNames(css: string): Set<string> {
  return new Set(
    [...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1] ?? ""),
  );
}

/** True for a file these rules read: not a token file, and not a test, which holds samples. */
export function mustUseTokens(file: string): boolean {
  return (
    !/(?:^|[\\/])styles[\\/]tokens[\\/]/.test(file) &&
    !/\.test\.tsx?$/.test(file)
  );
}

/** What is wrong in `text`, the content of `file`, with the line of each. */
export function colourProblems(
  file: string,
  text: string,
  primitives: ReadonlySet<string>,
): string[] {
  const css = file.endsWith(".css");
  const named = css ? NAMED_IN_CSS : NAMED_IN_CODE;
  return withoutComments(text, css)
    .split("\n")
    .flatMap((line, index) => {
      const at = `${file}:${index + 1}`;
      const problems = (line.match(/--[\w-]+/g) ?? [])
        .filter((name) => primitives.has(name))
        .map((name) => `${at}: names the primitive ${name}`);
      if (RAW.test(line) || named.test(line))
        problems.push(`${at}: a raw colour outside the token files`);
      return problems;
    });
}
