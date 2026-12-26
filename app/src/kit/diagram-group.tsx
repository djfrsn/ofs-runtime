/**
 * A group of the drawing: stages that a label in the factory's file puts together. Open, it is a
 * box around them with its name at its head; closed, one card that says what is in it. It is one
 * button in both, so the focus stays on it when it opens and closes.
 */
import type { RefObject } from "react";
import type { DiagramNode } from "./diagram-marks.tsx";
import { BlockName, BlockWords, Hand, Now, saidOf } from "./diagram-node.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

export function Group(props: {
  readonly node: DiagramNode;
  readonly over: RefObject<HTMLElement | null>;
  readonly onToggle: ((id: string) => void) | undefined;
}) {
  const { node, over, onToggle } = props;
  const { x, y, w, h, name, open = false } = node;
  const said = saidOf(node);
  const marks = (
    <>
      <Now node={node} over={over} />
      <Hand node={node} over={over} />
    </>
  );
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
        side="bottom"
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
              <BlockName name={name} />
              <RecordIcon name="gather" />
            </>
          ) : (
            <span className="kit-diagram-face" aria-hidden="true">
              <span className="kit-diagram-words" data-beside={node.noteBeside}>
                <BlockWords {...node} />
                {node.marksUnder === true && (
                  <span className="kit-diagram-marks">{marks}</span>
                )}
              </span>
              <span className="kit-diagram-marks">
                {node.marksUnder !== true && marks}
                <span className="kit-diagram-mark" data-spread="true">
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
