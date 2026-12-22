/** TanStack Virtual: 5,000 rows, of which only the ones in view are in the document. */
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";

const ROWS = 5000;
const ROW_HEIGHT = 28;

export function LongList() {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useVirtualizer({
    count: ROWS,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 4,
  });
  return (
    // Focusable, so the keyboard can scroll it.
    <div
      ref={scroller}
      className="scroller"
      role="region"
      aria-label="5,000 rows"
      tabIndex={0}
    >
      <ul style={{ height: list.getTotalSize() }}>
        {list.getVirtualItems().map((row) => (
          <li
            key={row.key}
            aria-setsize={ROWS}
            aria-posinset={row.index + 1}
            style={{
              height: row.size,
              transform: `translateY(${row.start}px)`,
            }}
          >
            Row {row.index + 1}
          </li>
        ))}
      </ul>
    </div>
  );
}
