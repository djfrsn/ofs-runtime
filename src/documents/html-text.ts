/**
 * HTML to the text a reader sees. A document attached to a task may be a self-contained HTML
 * page (docs/execution.md); a stage is given its text, not its markup.
 *
 * What it does: drops comments and the whole of every `script` and `style` element (content
 * included, even when the element is never closed), keeps headings, list items, table cells and
 * the target of each link readable, turns the block elements into line breaks, removes every
 * remaining tag and then decodes the character references — in that order, so a reference that
 * spells a tag (`&lt;script&gt;`) stays text and never becomes markup.
 *
 * What it does not do: it is not a parser. A `>` inside an attribute value ends a tag for it, and
 * `pre` keeps no spacing of its own. That is enough for the one thing it is for: giving an agent
 * the words of a page written by a person or by another agent. No dependency.
 */

/**
 * The named character references, by code point: the whole HTML 4.01 set — the Latin-1 block,
 * the symbols, the Greek letters and the special characters — and `apos`, which HTML5 added.
 * Names are case-sensitive, as HTML's are (`&Eacute;` is not `&eacute;`), and a name this table
 * does not hold is left as the page wrote it (decision 269).
 *
 * The Latin-1 block is one ordered list, because there a name's position **is** its code point:
 * the first is U+00A0 and each one after it the next, 96 names to U+00FF.
 */
const LATIN1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr " +
  "deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest " +
  "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml " +
  "ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
  "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml " +
  "eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";

/** The rest, each as `name=code point` in decimal, in code-point order within each block. */
const NAMED_CODES = `
  quot=34 amp=38 apos=39 lt=60 gt=62
  OElig=338 oelig=339 Scaron=352 scaron=353 Yuml=376 fnof=402 circ=710 tilde=732
  Alpha=913 Beta=914 Gamma=915 Delta=916 Epsilon=917 Zeta=918 Eta=919 Theta=920
  Iota=921 Kappa=922 Lambda=923 Mu=924 Nu=925 Xi=926 Omicron=927 Pi=928
  Rho=929 Sigma=931 Tau=932 Upsilon=933 Phi=934 Chi=935 Psi=936 Omega=937
  alpha=945 beta=946 gamma=947 delta=948 epsilon=949 zeta=950 eta=951 theta=952
  iota=953 kappa=954 lambda=955 mu=956 nu=957 xi=958 omicron=959 pi=960
  rho=961 sigmaf=962 sigma=963 tau=964 upsilon=965 phi=966 chi=967 psi=968
  omega=969 thetasym=977 upsih=978 piv=982
  ensp=8194 emsp=8195 thinsp=8201 zwnj=8204 zwj=8205 lrm=8206 rlm=8207
  ndash=8211 mdash=8212 lsquo=8216 rsquo=8217 sbquo=8218 ldquo=8220 rdquo=8221 bdquo=8222
  dagger=8224 Dagger=8225 bull=8226 hellip=8230 permil=8240 prime=8242 Prime=8243
  lsaquo=8249 rsaquo=8250 oline=8254 frasl=8260 euro=8364
  image=8465 weierp=8472 real=8476 trade=8482 alefsym=8501
  larr=8592 uarr=8593 rarr=8594 darr=8595 harr=8596 crarr=8629
  lArr=8656 uArr=8657 rArr=8658 dArr=8659 hArr=8660
  forall=8704 part=8706 exist=8707 empty=8709 nabla=8711 isin=8712 notin=8713 ni=8715
  prod=8719 sum=8721 minus=8722 lowast=8727 radic=8730 prop=8733 infin=8734 ang=8736
  and=8743 or=8744 cap=8745 cup=8746 int=8747 there4=8756 sim=8764 cong=8773
  asymp=8776 ne=8800 equiv=8801 le=8804 ge=8805 sub=8834 sup=8835 nsub=8836
  sube=8838 supe=8839 oplus=8853 otimes=8855 perp=8869 sdot=8901
  lceil=8968 rceil=8969 lfloor=8970 rfloor=8971 loz=9674
  spades=9824 clubs=9827 hearts=9829 diams=9830 lang=10216 rang=10217
`;

/** One `name=code point` pair of the table; a mistake in it throws when the table is built. */
function namedCode(pair: string): [string, string] {
  const [name = "", code = ""] = pair.split("=");
  return [name, String.fromCodePoint(Number(code))];
}

/** Every named reference, looked up by the exact name the page wrote. */
const NAMED = new Map<string, string>([
  ...LATIN1.split(/\s+/).map((name, index): [string, string] => [
    name,
    String.fromCodePoint(0xa0 + index),
  ]),
  ...NAMED_CODES.trim().split(/\s+/).map(namedCode),
]);

/** One code point, or "" when the digits name none. */
function codePoint(digits: string, hex: boolean): string {
  const value = Number.parseInt(digits, hex ? 16 : 10);
  if (!Number.isFinite(value) || value <= 0 || value > 0x10ffff) return "";
  try {
    return String.fromCodePoint(value);
  } catch {
    return "";
  }
}

/** Decodes the character references of a text: every named one above and every numeric one. */
export function decodeEntities(text: string): string {
  return text.replace(
    /&(#[Xx][0-9A-Fa-f]+|#[0-9]+|[A-Za-z][A-Za-z0-9]{1,31});/g,
    (whole, body: string) => {
      if (body.startsWith("#")) {
        const hex = body[1] === "x" || body[1] === "X";
        const decoded = codePoint(hex ? body.slice(2) : body.slice(1), hex);
        return decoded === "" ? whole : decoded;
      }
      return NAMED.get(body) ?? whole;
    },
  );
}

/** Elements whose content is never text: dropped whole, closed or not. */
const DROPPED = ["script", "style", "template", "noscript"];

/**
 * Drops the comments and every element of `DROPPED`, content and all.
 *
 * Why two patterns are enough, although `[^>]*` stops at a `>` inside an attribute value: each
 * match starts at `<tag` and ends at the **first** closing tag at or after it, so whatever the
 * opening tag holds — a `>`, a quoted `</script>` — the span removed always covers the element's
 * content. An opening tag whose attribute hides punctuation can make the span longer than a
 * browser would read, never shorter, and longer is the safe direction here: nothing of a script
 * or a style can come out as text. `\b` keeps `<scripts>` from matching `<script`. The second
 * pattern is the element that is never closed: it runs to the end of the page.
 */
function dropElements(html: string): string {
  let out = html.replace(/<!--[\s\S]*?-->/g, " ");
  for (const tag of DROPPED) {
    out = out
      .replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi"), " ")
      .replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, "i"), " ");
  }
  return out;
}

/** The `href` of an opening `a` tag, or "". */
function hrefOf(openTag: string): string {
  const quoted = /href\s*=\s*("([^"]*)"|'([^']*)')/i.exec(openTag);
  const bare = /href\s*=\s*([^\s"'>]+)/i.exec(openTag);
  return (quoted?.[2] ?? quoted?.[3] ?? bare?.[1] ?? "").trim();
}

/**
 * `<a href="x">text</a>` becomes `text (x)`, so the target is readable as part of the text. A
 * link whose text is already its target is not said twice; a link with no text at all (an image,
 * or nothing) keeps the target alone, which is all a reader has of it.
 */
function links(html: string): string {
  return html.replace(
    /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi,
    (_whole, open: string, inner: string) => {
      const href = hrefOf(open);
      const plain = inner.replace(/<[^>]*>/g, "").trim();
      return href === "" || plain === href ? inner : `${inner} (${href})`;
    },
  );
}

/** Block elements: each one starts a line of its own. */
const BLOCKS =
  "p|div|section|article|header|footer|main|nav|aside|ul|ol|dl|dt|dd|table|thead|tbody|tfoot|blockquote|pre|figure|figcaption|form|fieldset|details|summary|address";

/** Turns the structure a reader sees into line breaks, bullets and cell separators. */
function structure(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n---\n")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n")
    .replace(/<\/h[1-6]\s*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(td|th)\s*>/gi, " | ")
    .replace(/<\/tr\s*>/gi, "\n")
    .replace(new RegExp(`</?(?:${BLOCKS})\\b[^>]*>`, "gi"), "\n");
}

/** One blank line between blocks at most, no trailing spaces, no empty cell at a line's end. */
function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]+/g, " ")
        .replace(/\s*\|\s*$/, "")
        .trim(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The spaces a reader cannot tell from a space: no-break, en, em, thin. */
const SPACES = /[\u00a0\u2002\u2003\u2009]/g;

/**
 * The marks a reader does not see at all: a soft hyphen, the zero-width joiners and the
 * direction marks. They go rather than become a space: they sit inside a word.
 */
const INVISIBLE = /[\u00ad\u200c-\u200f]/g;

/** The text of an HTML document as a reader sees it. */
export function htmlToText(html: string): string {
  const stripped = structure(
    links(dropElements(html.replace(/\r\n?/g, "\n"))),
  ).replace(/<[^>]*>/g, "");
  // The spaces a reader cannot tell from a space become one (`tidy` then collapses the runs),
  // and the marks a reader cannot see at all go.
  return tidy(
    decodeEntities(stripped).replace(SPACES, " ").replace(INVISIBLE, ""),
  );
}

/** The text a stage is given for a document of each kind: HTML as read, the others as written. */
export function documentText(kind: string, content: string): string {
  return kind === "html" ? htmlToText(content) : content;
}
