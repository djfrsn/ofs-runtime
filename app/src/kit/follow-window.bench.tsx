import {
  type BenchSection,
  type BenchState,
  type Surface,
  useHeld,
  useOnce,
  useStage,
} from "../workbench/bench.tsx";

import { FollowWindow, ScrollWindow } from "./follow-window.tsx";
import { LONG } from "./samples.ts";
import { EventLine, StageList } from "./stage-list.tsx";
import { Text } from "./text.tsx";

const FEW = 12;

/** A list in its window; with `up` somebody scrolled to its start, and then `more` rows came. */
function Following(props: {
  readonly name: string;
  readonly up?: boolean;
  readonly more?: number;
}) {
  const { name, up = false, more = 0 } = props;
  const [count, setCount] = useHeld(FEW);
  const stage = useStage();
  useOnce(() => {
    const area = stage.current?.querySelector("[role=region]");
    if (!up || !area) return;
    // The window hears of its size at the end of the first frame, and of a scroll in the next one.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        area.scrollTop = 0;
        requestAnimationFrame(() => setCount(FEW + more));
      }),
    );
  });
  const rows = Array.from({ length: count }, (_, at) => `row ${at + 1}`);
  return (
    <div ref={stage}>
      <FollowWindow
        label={name}
        rows={rows}
        shows={undefined}
        turned={undefined}
      >
        {() => (
          <StageList label={`${name}, its rows`}>
            {rows.map((row) => (
              <EventLine key={row} icon="info" text={`Something: ${row}`} />
            ))}
          </StageList>
        )}
      </FollowWindow>
    </div>
  );
}

const news = (surface: Surface, so: string) => (
  <Following name={`Three new, ${so}, on ${surface}`} up more={3} />
);

const STATES: readonly BenchState[] = [
  {
    name: "at the newest",
    draw: (surface) => <Following name={`At the newest, on ${surface}`} />,
  },
  {
    name: "scrolled up",
    draw: (surface) => <Following name={`Scrolled up, on ${surface}`} up />,
  },
  {
    name: "scrolled up, and three came",
    draw: (surface) => news(surface, "at rest"),
  },
  {
    name: "scrolled up, and three came, hover",
    force: "hover",
    draw: (surface) => news(surface, "hover"),
  },
  {
    name: "scrolled up, and three came, focus",
    force: "focus",
    draw: (surface) => news(surface, "focus"),
  },
  {
    name: "another view, from its start",
    draw: (surface) => (
      <ScrollWindow label={`Another view, on ${surface}`}>
        <Text look="note" text={LONG} />
      </ScrollWindow>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "follow-window", title: "FollowWindow", states: STATES },
];
