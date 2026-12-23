/** The tokens no theme changes, drawn to scale: type, space, radius, shadow and size. */
import { Section, tokenValue } from "./section.tsx";

const TYPE_STYLES = [
  "display",
  "page-title",
  "section-title",
  "kpi-value",
  "group-title",
  "card-title",
  "box-title",
  "nav",
  "nav-label",
  "nav-group",
  "nav-branch",
  "nav-note",
  "nav-count",
  "nav-name",
  "body",
  "lead",
  "secondary",
  "note",
  "label",
  "micro",
  "overline",
  "mono-title",
  "mono-id",
  "mono-code",
  "mono-note",
  "mono-micro",
];
const SPACES = [1, 2, 3, 4, 6, 8].map((step) => `space-${step}`);
const RADII = ["sm", "md", "lg", "xl", "pill", "2xl"].map(
  (step) => `radius-${step}`,
);
const SHADOWS = [
  "float",
  "composer",
  "toast",
  "tour",
  "request",
  "request-focus",
].map((use) => `shadow-${use}`);
const SIZES = [
  "topbar",
  "sidebar",
  "rail",
  "nav-row",
  "button",
  "icon-button",
  "node",
  "inspector",
].map((part) => `size-${part}`);

/** The sizes the parts in `src/kit` use. */
const PART_SIZES = [
  "hit",
  "icon",
  "dot",
  "button-dense",
  "button-small",
  "button-large",
  "mark",
  "wait",
  "banner",
  "switch",
  "switch-height",
  "switch-knob",
  "switch-gap",
  "check",
  "check-mark",
  "pill",
  "count",
  "tab",
  "textarea",
  "popup",
  "toast",
  "dialog",
  "row",
  "column-small",
  "column-medium",
  "column-large",
  "pane-small",
  "pane-medium",
  "pane-large",
  "list",
  "progress",
  "sparkline",
  "chart",
  "chart-bar",
  "chart-hatch",
  "chart-dot",
  "chart-line",
  "chart-swatch",
  "stage",
  "stage-drawing",
  "request-chip",
  "request-pick",
  "request-glyph",
  "request-drop",
  "icon-chip",
].map((part) => `size-${part}`);

const typeValue = (name: string) =>
  ["size", "line", "weight", "tracking"]
    .map((part) => tokenValue(`text-${name}-${part}`))
    .join(" / ");

export function TypeStyles() {
  return (
    <Section title="Type">
      <p>Size, line height, weight and tracking of each style.</p>
      <ul className="bench-list">
        {TYPE_STYLES.map((name) => (
          <li key={name} className="bench-type" data-token={`text-${name}`}>
            <span className="bench-name">{name}</span>
            <span className="bench-value">{typeValue(name)}</span>
            <span
              className="bench-line"
              style={{
                font: `var(--ofs-text-${name})`,
                letterSpacing: `var(--ofs-text-${name}-tracking)`,
                textTransform: name === "overline" ? "uppercase" : "none",
              }}
            >
              Two checks ran and both passed in 1,204 s
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** A list of tokens, each with its value and an element whose `property` is the token. */
function Scale(props: {
  readonly title: string;
  readonly tokens: readonly string[];
  readonly property: "width" | "borderRadius" | "boxShadow";
}) {
  const drawnAs = props.property === "width" ? "bench-bar" : "bench-box";
  return (
    <Section title={props.title}>
      <ul className="bench-list bench-scale">
        {props.tokens.map((name) => (
          <li key={name} data-token={name}>
            <span className="bench-name">{name}</span>
            <span className="bench-value">{tokenValue(name)}</span>
            <span
              className={drawnAs}
              style={{ [props.property]: `var(--ofs-${name})` }}
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Scales() {
  return (
    <>
      <Scale title="Space" tokens={SPACES} property="width" />
      <Scale title="Radius" tokens={RADII} property="borderRadius" />
      <Scale title="Shadow" tokens={SHADOWS} property="boxShadow" />
      <Scale title="Size" tokens={SIZES} property="width" />
      <Scale title="Parts" tokens={PART_SIZES} property="width" />
    </>
  );
}
