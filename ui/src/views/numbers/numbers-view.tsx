/**
 * Numbers (`#/numbers`): what finished in a time range, what it cost, what needed a person, how
 * long it took and what had to be done again, over one factory or all of them together, split by
 * worker, model or adapter if asked.
 *
 * The page computes no number of its own: every value, every definition and every list of tasks
 * behind a number comes from `/api/numbers`. The controls are in the address
 * (`?range=`, `factory=`, `split=`), written in place, so a choice does not scroll the page or
 * move the focus; the controls and what is shown stay while the next numbers load, and a new
 * event reloads them without losing the reader's place.
 */
import { useEffect, useState } from "react";
import type { NumbersResponse } from "../../../../src/ui/web/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { plural } from "../../format.ts";
import { ErrorBox } from "../../kit/alert.tsx";
import { SectionTitle, ViewTitle } from "../../kit/text.tsx";
import type { Route } from "../../shell/routes.ts";
import {
  type Controls,
  controlsQuery,
  numbersHref,
  pick,
  RANGES,
  readControls,
  SPLITS,
} from "./controls.ts";
import { GroupBlock, groupTitle, SplitOutcomes } from "./group-block.tsx";
import { DenialNumbers } from "./named-numbers.tsx";
import { definitionOf } from "./number-specs.ts";
import { NoNumbers } from "./no-numbers.tsx";
import { rangeWords } from "./numbers-format.ts";
import { numbersSchema } from "./schema.ts";
import { SelectField } from "./select-field.tsx";

function Toolbar(props: {
  readonly data: NumbersResponse;
  readonly controls: Controls;
  readonly onChange: (next: Controls) => void;
}) {
  const { data, controls, onChange } = props;
  const definitions = ["range", "scope", "split"]
    .map((id) => definitionOf(data.definitions, id))
    .filter((text) => text !== "");
  return (
    <>
      <div
        data-slot="numbers-controls"
        className="mb-xs flex flex-wrap items-end gap-sm"
      >
        <SelectField
          id="n-range"
          label="Range"
          value={controls.range}
          options={RANGES}
          onChange={(v) =>
            onChange({ ...controls, range: pick(RANGES, v, "7d") })
          }
        />
        <SelectField
          id="n-factory"
          label="Scope"
          value={controls.factory}
          options={[
            { value: "", label: "All factories together" },
            ...data.factories.map((f) => ({ value: f.id, label: f.name })),
          ]}
          onChange={(v) => onChange({ ...controls, factory: v })}
        />
        <SelectField
          id="n-split"
          label="Split"
          value={controls.split}
          options={SPLITS}
          onChange={(v) =>
            onChange({ ...controls, split: pick(SPLITS, v, "none") })
          }
        />
      </div>
      <p
        data-slot="numbers-range-note"
        className="m-0 mb-sm max-w-190 text-sm text-muted"
      >
        {definitions.join(" ")}
      </p>
    </>
  );
}

/** Every number of the range: the whole of it, its permission denials, then each group. */
export function NumbersBody(props: { readonly data: NumbersResponse }) {
  const { data } = props;
  if (data.unreadable !== undefined || data.tasks === 0) {
    return <NoNumbers data={data} />;
  }
  return (
    <div data-slot="numbers">
      <SectionTitle id="numbers-total-title">
        All tasks that finished · {plural(data.tasks, "task")}
      </SectionTitle>
      <GroupBlock
        prefix="total"
        group={data.total}
        definitions={data.definitions}
      />
      <section aria-labelledby="numbers-denials-title">
        <SectionTitle id="numbers-denials-title" level={3}>
          Permission denials
        </SectionTitle>
        <DenialNumbers rows={data.denials} />
        <p className="m-0 mt-xs max-w-190 text-sm text-muted">
          {definitionOf(data.definitions, "denials")}
        </p>
      </section>
      {data.split !== "none" && data.groups.length > 0 ? (
        <SplitOutcomes data={data} />
      ) : null}
      {data.groups.map((group, index) => (
        <section
          key={group.key}
          aria-labelledby={`numbers-group-${index}`}
          data-slot="numbers-group"
        >
          <SectionTitle id={`numbers-group-${index}`}>
            {groupTitle(group, data.split)}
          </SectionTitle>
          <GroupBlock
            prefix={`group-${index}`}
            group={group}
            definitions={data.definitions}
          />
        </section>
      ))}
    </div>
  );
}

/** The controls an address names, followed whenever the address changes from outside. */
function useControls(route: Route): readonly [Controls, (c: Controls) => void] {
  const [controls, setControls] = useState(() => readControls(route.query));
  const [seen, setSeen] = useState(route);
  if (route !== seen) {
    setSeen(route);
    setControls(readControls(route.query));
  }
  useEffect(() => {
    // In place: no hashchange, so the view stays, and only the address follows the controls.
    const href = numbersHref(controls);
    if (window.location.hash !== href)
      window.history.replaceState(null, "", href);
  }, [controls]);
  return [controls, setControls];
}

export function NumbersView(props: { readonly route: Route }) {
  const [controls, setControls] = useControls(props.route);
  const resource = useResource(
    `/api/numbers?${controlsQuery(controls)}`,
    numbersSchema,
  );
  // What is shown stays while the next numbers load, so the controls keep the focus.
  const [shown, setShown] = useState<NumbersResponse | null>(null);
  if (resource.kind === "ready" && resource.data !== shown) {
    setShown(resource.data);
  }
  const head = (
    <div
      data-slot="view-head"
      className="mb-md flex flex-wrap items-baseline gap-x-lg gap-y-xs"
    >
      <ViewTitle>Numbers</ViewTitle>
      <p role="status" aria-live="polite" className="m-0 text-sm text-muted">
        {shown === null
          ? ""
          : `${plural(shown.tasks, "task")} finished in this range · ${rangeWords(shown)}`}
      </p>
    </div>
  );
  if (shown === null) {
    return (
      <>
        {head}
        {resource.kind === "failed" ? (
          <ErrorBox
            title="The numbers could not be loaded"
            message={resource.message}
          />
        ) : (
          <p className="text-muted">Loading the numbers…</p>
        )}
      </>
    );
  }
  return (
    <>
      {head}
      <Toolbar data={shown} controls={controls} onChange={setControls} />
      <div aria-busy={resource.kind === "loading"} data-slot="numbers-results">
        {resource.kind === "failed" ? (
          <ErrorBox
            title="These numbers could not be loaded"
            message={resource.message}
          />
        ) : (
          <NumbersBody data={shown} />
        )}
      </div>
    </>
  );
}
