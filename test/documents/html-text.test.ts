/**
 * HTML to the text a reader sees (`src/documents/html-text.ts`), on pages of the shape an agent
 * or a person actually writes: a design with headings, lists, a table and links, and the hostile
 * cases — a script, a style, a comment, an unclosed element, an opening tag whose attribute holds
 * a `>` or a closing tag, a reference that spells a tag, a link with no text of its own.
 */
import { describe, expect, it } from "vitest";
import {
  decodeEntities,
  documentText,
  htmlToText,
} from "../../src/documents/html-text.js";

const DESIGN = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Gift message &amp; packing slip</title>
    <style>
      body { font-family: system-ui; }
      h1::after { content: "<not a tag>"; }
    </style>
    <script type="module">
      const hidden = "<h1>never read</h1>";
      document.title = hidden;
    </script>
  </head>
  <body>
    <!-- a note to the next designer -->
    <h1>Gift message field</h1>
    <p>An optional note the buyer adds at checkout &mdash; never required.</p>
    <h2>Rules</h2>
    <ul>
      <li>At most 200 characters</li>
      <li>Shown on the packing slip</li>
    </ul>
    <table>
      <tr><th>Field</th><th>Limit</th></tr>
      <tr><td>message</td><td>200</td></tr>
    </table>
    <p>It sits under the <a href="https://example.invalid/checkout">order summary</a>.</p>
    <p>An entity that spells a tag: &lt;script&gt;alert(1)&lt;/script&gt;</p>
  </body>
</html>
`;

describe("htmlToText", () => {
  const text = htmlToText(DESIGN);

  it("keeps the headings, the list and the table cells a reader sees", () => {
    expect(text).toContain("Gift message field");
    expect(text).toContain("Rules");
    expect(text).toContain("- At most 200 characters");
    expect(text).toContain("- Shown on the packing slip");
    expect(text).toContain("Field | Limit");
    expect(text).toContain("message | 200");
  });

  it("keeps each link's target readable beside its text", () => {
    expect(text).toContain("order summary (https://example.invalid/checkout)");
  });

  it("drops script and style content, tags and comments", () => {
    expect(text).not.toContain("never read");
    expect(text).not.toContain("document.title");
    expect(text).not.toContain("font-family");
    expect(text).not.toContain("<not a tag>");
    expect(text).not.toContain("a note to the next designer");
    for (const tag of [
      "<html",
      "<head",
      "<body",
      "<h1",
      "<p>",
      "<li",
      "<table",
    ])
      expect(text, tag).not.toContain(tag);
  });

  it("decodes the entities last, so one that spells a tag stays text", () => {
    expect(text).toContain("never required");
    expect(text).toContain(
      "An entity that spells a tag: <script>alert(1)</script>",
    );
  });

  it("leaves no run of blank lines and no trailing spaces", () => {
    expect(text).not.toMatch(/\n{3}/);
    expect(text).not.toMatch(/[ \t]\n/);
    expect(text.startsWith(" ")).toBe(false);
  });

  it("drops a script that is never closed, to the end of the page", () => {
    expect(
      htmlToText(
        "<p>before</p><script>const secret = 1; // the page ends here",
      ),
    ).toBe("before");
  });

  it("drops a script or a style whose opening tag holds the tag's own punctuation", () => {
    // A `>` inside an attribute value does not end the tag for a browser, and must not end it
    // here either: everything between the tags goes.
    for (const page of [
      '<p>before</p><script data-x=">">secret</script><p>after</p>',
      "<p>before</p><script data-x='>'>secret</script><p>after</p>",
      '<p>before</p><style media=">">secret { color: red }</style><p>after</p>',
      // A closing tag inside a quoted attribute value is part of the attribute, not the end.
      '<p>before</p><script data-x="</script>">secret</script><p>after</p>',
      '<p>before</p><script\n  data-x = ">" >secret</script><p>after</p>',
      '<p>before</p><SCRIPT DATA-X=">">secret</SCRIPT ><p>after</p>',
    ]) {
      expect(htmlToText(page), page).toBe("before\n\nafter");
    }
    // An element of a name that only starts the same way is left alone.
    expect(htmlToText("<p><scripts>kept</scripts></p>")).toBe("kept");
  });

  it("reads a link with an unquoted or a single-quoted target", () => {
    expect(htmlToText("<a href=/docs/one>one</a>")).toBe("one (/docs/one)");
    expect(htmlToText("<a href='/two'>two</a>")).toBe("two (/two)");
    // A link whose text is already its target is not repeated.
    expect(htmlToText("<a href='/two'>/two</a>")).toBe("/two");
    // A link with no target is its text.
    expect(htmlToText("<a>plain</a>")).toBe("plain");
    // A link with no text at all keeps its target: that is all a reader has of it.
    expect(htmlToText('<a href="https://example.test"></a>')).toBe(
      "(https://example.test)",
    );
    expect(htmlToText('<p>see <a href="/docs"><img src="x.png"></a></p>')).toBe(
      "see (/docs)",
    );
  });

  it("turns a break, a rule and the spaces a reader cannot tell apart into what they see", () => {
    expect(htmlToText("a<br>b<hr>c")).toBe("a\nb\n---\nc");
    expect(htmlToText("<p>one&nbsp;two</p>")).toBe("one two");
    expect(htmlToText("<p>one&ensp;two&emsp;three&thinsp;four</p>")).toBe(
      "one two three four",
    );
    // The marks a reader cannot see at all are gone, not turned into spaces.
    expect(htmlToText("<p>re&shy;ally&zwnj;one&lrm; two</p>")).toBe(
      "reallyone two",
    );
  });

  it("keeps the words of a page written with accents and symbols", () => {
    expect(
      htmlToText(
        "<h1>Caf&eacute; r&eacute;sum&eacute;</h1><p>Acme&trade; &copy; 2026 &mdash; 100&nbsp;&euro;</p>",
      ),
    ).toBe("Café résumé\n\nAcme™ © 2026 — 100 €");
  });
});

describe("decodeEntities", () => {
  it("decodes the named, decimal and hexadecimal forms", () => {
    expect(decodeEntities("&amp;&lt;&gt;&quot;&apos;")).toBe("&<>\"'");
    expect(decodeEntities("&#8212;&#x2014;&#X2014;")).toBe("———");
  });

  it("decodes the whole Latin-1 block, where a name's place is its code point", () => {
    // The ends and the middle of the block, so the list cannot be off by one.
    expect(decodeEntities("&iexcl;&cent;&pound;")).toBe("¡¢£");
    expect(decodeEntities("&eacute;&ccedil;&uuml;&ntilde;")).toBe("éçüñ");
    expect(decodeEntities("&Eacute;&Ccedil;&Uuml;&Ntilde;")).toBe("ÉÇÜÑ");
    expect(decodeEntities("&szlig;&aelig;&oslash;&yuml;")).toBe("ßæøÿ");
    expect(decodeEntities("&frac12;&times;&divide;&deg;&micro;")).toBe("½×÷°µ");
  });

  it("decodes the symbols, the Greek letters and the punctuation", () => {
    expect(decodeEntities("&reg;&copy;&trade;&euro;&permil;")).toBe("®©™€‰");
    expect(decodeEntities("&alpha;&beta;&Omega;&pi;&sigmaf;")).toBe("αβΩπς");
    expect(decodeEntities("&ndash;&mdash;&hellip;&bull;&dagger;")).toBe(
      "–—…•†",
    );
    expect(decodeEntities("&larr;&rarr;&harr;&rArr;")).toBe("←→↔⇒");
    expect(decodeEntities("&le;&ge;&ne;&asymp;&infin;&sum;&radic;")).toBe(
      "≤≥≠≈∞∑√",
    );
    expect(decodeEntities("&lsaquo;&rsaquo;&laquo;&raquo;")).toBe("‹›«»");
  });

  it("reads a name as HTML does: exactly, and case by case", () => {
    expect(decodeEntities("&dagger;")).toBe("†");
    expect(decodeEntities("&Dagger;")).toBe("‡");
    // A spelling HTML does not have is not guessed at: it stays as the page wrote it.
    expect(decodeEntities("&HELLIP;")).toBe("&HELLIP;");
    expect(decodeEntities("&EACUTE;")).toBe("&EACUTE;");
  });

  it("leaves what it does not know as it stands", () => {
    expect(decodeEntities("&nosuchentity;")).toBe("&nosuchentity;");
    expect(decodeEntities("&#0;")).toBe("&#0;");
    expect(decodeEntities("&#x110000;")).toBe("&#x110000;");
    expect(decodeEntities("100% & more")).toBe("100% & more");
    // A reference with no semicolon is not one here.
    expect(decodeEntities("&amp and &eacute")).toBe("&amp and &eacute");
  });
});

describe("documentText", () => {
  it("reads an HTML page and leaves Markdown and plain text as written", () => {
    expect(documentText("html", "<h1>A</h1>")).toBe("A");
    expect(documentText("markdown", "# A\n\n- one\n")).toBe("# A\n\n- one\n");
    expect(documentText("text", "  kept  \n")).toBe("  kept  \n");
  });
});
