/**
 * Shiki, as the kit has it (`kit/highlighter.ts`), with Base UI's select to choose the sample. Its
 * tokens are drawn by React in the kit's colours, and not as markup with a `style` attribute.
 */
import { Select } from "@base-ui/react/select";
import { Fragment, useRef, useState } from "react";
import { highlight } from "./kit/highlighter.ts";
import "./kit/syntax.css";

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
        <code className="kit-syntax">
          {highlight(sample.code.split("\n"), sample.value)?.map((line, at) => (
            <Fragment key={`line ${at + 1}`}>
              {at > 0 && "\n"}
              {line.map(({ from, text, token }) => (
                <span key={from} data-token={token}>
                  {text}
                </span>
              ))}
            </Fragment>
          ))}
        </code>
      </pre>
    </>
  );
}
