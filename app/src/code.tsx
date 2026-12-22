/**
 * Shiki, with Base UI's select to choose the sample. Two of Shiki's defaults cannot run under the
 * policy, so neither is used: the regular expressions run in its JavaScript engine and not in
 * WebAssembly, and its tokens are drawn by React with the colours of styles.css (its CSS variable
 * theme) and not as markup with a `style` attribute.
 */
import { Select } from "@base-ui/react/select";
import { Fragment, useRef, useState } from "react";
import { createCssVariablesTheme, createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import diff from "shiki/langs/diff.mjs";
import json from "shiki/langs/json.mjs";
import markdown from "shiki/langs/markdown.mjs";
import shell from "shiki/langs/shellscript.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";

/** The languages of the control room, each with a sample. */
export const SAMPLES = [
  { value: "yaml", label: "YAML", code: "name: web\nstages: # two\n  - plan" },
  { value: "json", label: "JSON", code: '{ "verdict": "approved", "of": 2 }' },
  { value: "diff", label: "Diff", code: "@@ -1 +1 @@\n-const a = 1;\n+let a;" },
  { value: "shellscript", label: "Shell", code: 'npm run check && echo "ok"' },
  { value: "markdown", label: "Markdown", code: "# Plan\n\n- run `npm test`" },
  {
    value: "typescript",
    label: "TypeScript",
    code: 'export const gate: string = "ship"; // open',
  },
] as const;

type Sample = (typeof SAMPLES)[number];

const highlighter = createHighlighterCoreSync({
  engine: createJavaScriptRegexEngine(),
  themes: [createCssVariablesTheme()],
  langs: [yaml, json, diff, shell, markdown, typescript],
});

/** The tokens of `sample`, each with the text between it and the one before (line ends). */
function tokensOf(sample: Sample) {
  let end = 0;
  return highlighter
    .codeToTokensBase(sample.code, {
      lang: sample.value,
      theme: "css-variables",
    })
    .flat()
    .map((token) => {
      const { offset, content, color } = token;
      const before = sample.code.slice(end, offset);
      end = offset + content.length;
      return { offset, content, color, before };
    });
}

export function Code() {
  const [sample, setSample] = useState<Sample>(SAMPLES[0]);
  const listPlace = useRef<HTMLDivElement>(null);
  return (
    <>
      <Select.Root
        items={SAMPLES}
        value={sample.value}
        onValueChange={(value) =>
          setSample(SAMPLES.find((s) => s.value === value) ?? SAMPLES[0])
        }
      >
        <Select.Label>Language</Select.Label>
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        {/* Inside the page's landmark: a list has no role that may stand outside one. */}
        <Select.Portal container={listPlace}>
          <Select.Positioner>
            <Select.Popup className="popup">
              <Select.List>
                {SAMPLES.map(({ value, label }) => (
                  <Select.Item key={value} value={value} className="option">
                    <Select.ItemText>{label}</Select.ItemText>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
      <div ref={listPlace} />
      <pre>
        <code>
          {tokensOf(sample).map((token) => (
            <Fragment key={token.offset}>
              {token.before}
              <span style={{ color: token.color }}>{token.content}</span>
            </Fragment>
          ))}
        </code>
      </pre>
    </>
  );
}
