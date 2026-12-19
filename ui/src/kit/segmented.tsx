/**
 * Segmented control: one choice of a few, side by side (a range, a split, a theme). It is a
 * radio group: Tab enters it on the chosen option, the arrow keys move the choice, Home and End
 * go to the ends. A segment may carry an icon beside its word, never instead of it.
 */
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icons.tsx";

export interface Segment<V extends string> {
  readonly value: V;
  readonly label: string;
  readonly title?: string;
  /** One of the kit's icons, shown before the label. */
  readonly icon?: IconName;
  /** An icon drawn by the view, shown before the label (it wins over `icon`). */
  readonly iconNode?: ReactNode;
}

function SegmentIcon<V extends string>(props: {
  readonly segment: Segment<V>;
}) {
  const { icon, iconNode } = props.segment;
  if (iconNode !== undefined) return iconNode;
  return icon === undefined ? null : <Icon name={icon} />;
}

function nextIndex(key: string, index: number, count: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function SegmentedControl<V extends string>(props: {
  readonly label: string;
  readonly segments: readonly Segment<V>[];
  readonly value: V;
  readonly onChange: (value: V) => void;
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = props.segments.findIndex((s) => s.value === props.value);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextIndex(event.key, selected, props.segments.length);
    const segment = next === null ? undefined : props.segments[next];
    if (next === null || segment === undefined) return;
    event.preventDefault();
    props.onChange(segment.value);
    buttons.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      data-slot="segmented"
      onKeyDown={onKeyDown}
      className="inline-flex gap-3xs rounded-segment frame border-line bg-segment-track p-3xs"
    >
      {props.segments.map((segment, index) => {
        const checked = segment.value === props.value;
        return (
          <button
            key={segment.value}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked || (selected < 0 && index === 0) ? 0 : -1}
            title={segment.title}
            data-slot="segment"
            data-selected={checked ? "true" : undefined}
            onClick={() => props.onChange(segment.value)}
            className={cx(
              "focus-ring inline-flex cursor-pointer items-center gap-2xs rounded-segment frame px-sm text-sm",
              checked
                ? "border-line bg-segment font-semibold text-ink shadow-elevated"
                : "border-transparent bg-transparent text-muted hover:text-ink",
            )}
          >
            <SegmentIcon segment={segment} />
            {segment.label}
          </button>
        );
      })}
    </div>
  );
}
