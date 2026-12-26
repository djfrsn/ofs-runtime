/**
 * A group of the drawing: stages that a label in the factory's file puts together. Open, it is a
 * box around them with its name at its head; closed, one card that says what is in it. It is one
 * button in both, so the focus stays on it when it opens and closes.
 */
import type { RefObject } from "react";
import type { DiagramNode } from "./diagram-marks.tsx";
import { lined, Now, saidOf } from "./diagram-node.tsx";
import { Icon } from "./icon.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

const DECIDES = "A person decides inside";

export function Group(props: {
  readonly node: DiagramNode;
  readonly over: RefObject<HTMLElement | null>;
  readonly onToggle: ((id: string) => void) | undefined;
}) {
  const { node, over, onToggle } = props;
  const { x, y, w, h, name, note, open = false } = node;
  const decides = node.decides === true;
  const said = [
    ...saidOf({ ...node, decides: false }),
    ...(decides ? [DECIDES.toLowerCase()] : []),
  ];
  return (
    <div
      className="kit-diagram-node"
      data-drawn={open ? "box" : "card"}
      style={{
        left: x,
        top: y,
        width: w,
        height: open ? undefined : h,
        paddingInlineStart: open ? node.inset : undefined,
      }}
    >
      <Tooltip
        text={open ? "Close" : [...said, "Show its stages"].join(" · ")}
        within={over}
        passesEscape
        when={(button) => open || button.matches(":focus-visible")}
      >
        <button
          type="button"
          className={open ? "kit-diagram-head" : "kit-diagram-card"}
          data-group="true"
          data-near={node.near === true}
          data-id={node.id}
          aria-expanded={open}
          onClick={() => onToggle?.(node.id)}
        >
          <span className="kit-spoken">
            {[`${node.what} ${name.join(" ")}`, ...said].join(", ")}
          </span>
          {open ? (
            <>
              <span className="kit-diagram-name" aria-hidden="true">
                {lined(name)}
              </span>
              <RecordIcon name="gather" />
            </>
          ) : (
            <span className="kit-diagram-face" aria-hidden="true">
              <span className="kit-diagram-words">
                <span className="kit-diagram-name">{lined(name)}</span>
                <span className="kit-diagram-note">{note}</span>
              </span>
              <span className="kit-diagram-marks">
                <Now node={node} over={over} />
                {decides && (
                  <Tooltip text={DECIDES} within={over} passesEscape>
                    <span className="kit-diagram-mark">
                      <Icon name="gate" />
                    </span>
                  </Tooltip>
                )}
                <span className="kit-diagram-mark">
                  <RecordIcon name="spread" />
                </span>
              </span>
            </span>
          )}
        </button>
      </Tooltip>
    </div>
  );
}
