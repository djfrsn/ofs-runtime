/**
 * What a plugin adds, in the places of the pages (`../contributions/`): a view in each state a
 * place draws it in, the line of a view, and what plugins observed of a task.
 */
import {
  FACTORY_VIEWS,
  madeUpContributions,
  TASK,
} from "../contributions/seed.ts";
import { Lines } from "../contributions/places.tsx";
import { Observations, Panels } from "../contributions/slots.tsx";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";

const ANSWERS = new Map(madeUpContributions("storefront"));
const OF_TASK = [...ANSWERS].find(([path]) => path.includes(TASK))?.[1];

/** The views in one state, each under a title of this state's own: a page has one region of a name. */
const only = (state: string, of = "") =>
  FACTORY_VIEWS.filter((view) => view.state === state).map((view) => {
    const title = `${view.title}${of}`;
    return {
      ...view,
      title,
      ...(view.view !== undefined && { view: { ...view.view, title } }),
    };
  });

const ALL = ["fresh", "stale", "unavailable", "refused"].flatMap((state) =>
  only(state, ", among the others"),
);

const STATES: readonly BenchState[] = [
  { name: "A view, drawn", draw: () => <Panels views={only("fresh")} /> },
  {
    name: "A view whose plugin is behind",
    draw: () => <Panels views={only("stale")} />,
  },
  {
    name: "A view whose plugin does not answer",
    draw: () => <Panels views={only("unavailable")} />,
  },
  {
    name: "A view that could not be drawn",
    draw: () => <Panels views={only("refused")} />,
  },
  {
    name: "Every view of a factory, by id",
    draw: () => <Panels views={ALL} level={3} />,
  },
  {
    name: "A page of a plugin, under the frame's title",
    draw: () => <Panels views={only("fresh", ", as a page")} titled={false} />,
  },
  {
    name: "The lines in a row, cut where it ends",
    draw: () => <Lines views={FACTORY_VIEWS} inRow />,
  },
  {
    name: "The line of each view",
    draw: () => <Lines views={FACTORY_VIEWS} />,
  },
  {
    name: "Observed by plugins, older ones left out",
    draw: () => <Observations rows={OF_TASK?.observations ?? []} left={3} />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "contributions",
    title: "What plugins add",
    states: STATES,
    on: ["window"],
  },
];
