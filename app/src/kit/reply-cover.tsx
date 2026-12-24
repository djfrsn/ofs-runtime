/**
 * What lies over the box of a reply while the record waits for a person's answer elsewhere on the
 * page: one tint over all of the box, one line, and the way there. The box keeps its size and its
 * words under it. It is no dialog: it takes no focus when it comes.
 */
import { useEffect, useRef, useState } from "react";
import "./reply-cover.css";
import { Button } from "./button.tsx";
import { RecordIcon } from "./record-icon.tsx";

export interface Cover {
  /** What is waited for, in one line. */
  readonly text: string;
  /** The words of the button that leads there. */
  readonly way: string;
  readonly onGo: () => void;
}

/** With nothing to say it fades, saying what it said last, and is then gone. */
export function ReplyCover({ cover }: { readonly cover: Cover | undefined }) {
  const [last, setLast] = useState(cover);
  const layer = useRef<HTMLDivElement>(null);
  if (cover !== undefined && cover !== last) setLast(cover);
  const leaving = cover === undefined && last !== undefined;
  // Where nothing moves (reduced motion, no stylesheet) there is no end of a movement to wait for.
  useEffect(() => {
    if (!leaving || layer.current === null) return;
    const { animationDuration } = getComputedStyle(layer.current);
    if (!(Number.parseFloat(animationDuration) > 0)) setLast(undefined);
  }, [leaving]);
  const said = cover ?? last;
  if (said === undefined) return null;
  return (
    <div
      ref={layer}
      className="ofs-reply-cover"
      data-leaving={leaving || undefined}
      inert={leaving}
      onAnimationEnd={() => leaving && setLast(undefined)}
    >
      <p className="ofs-reply-cover-text">
        <RecordIcon name="hand" />
        {said.text}
      </p>
      <Button size="row" onClick={said.onGo}>
        {said.way}
      </Button>
    </div>
  );
}
