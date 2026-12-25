import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Chip, StatusPill } from "./pill.tsx";
import {
  FactCode,
  FactRows,
  Notice,
  OverCard,
  NothingYet,
  PlainPill,
  QuietLine,
  QuietMark,
  RequestCard,
  Strip,
  RecordHead,
  RequestBubble,
  SideCard,
  SideTabs,
} from "./record.tsx";
import { Link } from "./link.tsx";
import { PathList, type PathStep } from "./path-list.tsx";
import type { Rename } from "./record-name.tsx";
import { LONG, TASKS, TITLES, UNBROKEN } from "./samples.ts";
import { Text } from "./text.tsx";

const facts = (
  <FactRows
    rows={[
      {
        label: "Status",
        value: <StatusPill state="warn" word="Waiting" bare />,
      },
      { label: "Stage", value: <FactCode text="build › implement" /> },
      { label: "Started", value: "18m ago" },
    ]}
  />
);

/** The tabs of a side card, with the one that is chosen kept as a page keeps it. */
function Tabs({ name }: { readonly name: string }) {
  const [shown, setShown] = useHeld<"facts" | "later">("facts");
  return (
    <SideCard>
      <SideTabs
        label={name}
        shown={shown}
        onShow={setShown}
        tabs={[
          { id: "later", label: "Not built" },
          { id: "facts", label: "Facts", content: facts },
        ]}
      />
    </SideCard>
  );
}

/** The pencil of a head, whose field takes what is written and saves nothing. */
const renaming = (
  so: { open?: string; sending?: boolean; refused?: string } = {},
): Rename => ({
  label: "Rename",
  may: true,
  value: "search-index",
  without: "Rebuild the search index",
  most: 70,
  sending: so.sending === true,
  refused: so.refused,
  save: (_name, saved) => saved(),
  ...(so.open !== undefined && { open: so.open }),
});

const Renaming = (props: { readonly rename: Rename }) => (
  <RecordHead
    back={{ text: "Tasks", to: TASKS }}
    title="search-index"
    rename={props.rename}
    marks={<Chip text="Manual" />}
    facts="Started by sam in a terminal · 18m ago"
  />
);

/** A path of more than four stages, whose steps open and close; each has its name in the address. */
function PathToOpen({ name }: { readonly name: string }) {
  const [open, setOpen] = useHeld<string>("intake");
  const at = (id: string, state: PathStep["state"], times = 1): PathStep => ({
    id: `${name}/${id}`.replaceAll(" ", "-"),
    name: id,
    state,
    times,
    open: open === id,
    ...(state !== "ahead" && {
      onPress: () => setOpen(open === id ? "" : id),
    }),
  });
  return (
    <SideCard
      title={name}
      way={<Link small text="Open blueprint" to={TASKS} />}
    >
      <PathList
        where="at review"
        steps={[
          at("intake", "done", 2),
          at("plan", "done"),
          at("implement", "done", 2),
          at("review", "run"),
          at("deliver", "ahead"),
          at("publish", "ahead"),
        ]}
      />
    </SideCard>
  );
}

const RECORD_STATES: readonly BenchState[] = [
  {
    name: "head",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title="search-index"
        rename={renaming()}
        marks={
          <>
            <StatusPill state="warn" word="Waiting on you" bare />
            <Chip text="Manual" />
          </>
        }
        facts="Started by sam in a terminal · 18m ago"
      />
    ),
  },
  {
    name: "head, renaming",
    draw: () => <Renaming rename={renaming({ open: "Search index" })} />,
  },
  {
    name: "head, renaming: saving",
    draw: () => (
      <Renaming rename={renaming({ open: "Search index", sending: true })} />
    ),
  },
  {
    name: "head, renaming: refused",
    draw: () => (
      <Renaming
        rename={renaming({
          open: "Search index, again",
          refused: "this name has a character that is not shown",
        })}
      />
    ),
  },
  {
    name: "head, renaming: too long",
    draw: () => <Renaming rename={renaming({ open: UNBROKEN })} />,
  },
  {
    name: "head, renaming: no title yet",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title={TITLES[3].text}
        standIn
        rename={renaming({ open: "" })}
      />
    ),
  },
  {
    name: "head, with a ticket",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title={TITLES[2].text}
        ticket={TITLES[2].ticket}
        rename={renaming()}
        marks={<StatusPill state="run" word="Running" bare />}
        facts="Started by sam in a terminal · 18m ago"
      />
    ),
  },
  {
    name: "head, no title yet",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title={TITLES[3].text}
        standIn
        rename={renaming()}
        marks={<StatusPill state="run" word="Running" bare />}
        facts="Started by sam in a terminal · 18m ago"
      />
    ),
  },
  {
    name: "head, with an act",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title="search-index"
        marks={<Chip text="Manual" />}
        facts="Started by sam in a terminal · 18m ago"
        act={<Button look="ghost">Cancel task</Button>}
      />
    ),
  },
  {
    name: "head, long text",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title={UNBROKEN}
        marks={<Chip text="Manual" />}
        facts={LONG}
      />
    ),
  },
  {
    name: "request",
    // A named region: each surface's has its own name, as a page has one.
    draw: (surface) => (
      <RequestBubble label={`The request, on ${surface}`}>{LONG}</RequestBubble>
    ),
  },
  {
    name: "facts in tabs",
    draw: (surface) => <Tabs name={`About this, on ${surface}`} />,
  },
  {
    name: "path",
    draw: (surface) => (
      <SideCard title={`Path, on ${surface}`}>
        <PathList
          steps={[
            { id: "a", name: "intake", state: "done" },
            { id: "b", name: "build", state: "done" },
            { id: "c", name: "implement", state: "run" },
            { id: "d", after: true, name: "review", state: "wait" },
            { id: "e", after: true, name: "check", state: "fail" },
            { id: "f", after: true, name: "hold", state: "held" },
            {
              id: "h",
              after: true,
              name: "scoping",
              state: "closed",
              note: "not opened",
            },
            {
              id: "i",
              after: true,
              name: "spec-review",
              state: "preapproved",
              note: "pre-approved",
            },
            {
              id: "j",
              after: true,
              name: "ready-for-review",
              state: "stopped",
              note: "stopped here",
            },
            { id: "k", after: true, name: "publish", state: "cancelled" },
            { id: "g", name: UNBROKEN, state: "ahead" },
          ]}
        />
      </SideCard>
    ),
  },
  {
    name: "path, folded, with steps that open",
    draw: (surface) => <PathToOpen name={`Folded path, on ${surface}`} />,
  },
  {
    name: "notice: failed",
    draw: (surface) => (
      <Notice
        tone="fail"
        label={`Failed, on ${surface}`}
        title={
          <>
            Failed at <code>unit-tests</code>
          </>
        }
      >
        {LONG}
      </Notice>
    ),
  },
  {
    name: "notice: quiet",
    draw: (surface) => (
      <Notice tone="quiet" label={`Cancelled, on ${surface}`} title="Cancelled">
        The work was stopped.
      </Notice>
    ),
  },
  {
    name: "notice: settled",
    draw: (surface) => (
      <Notice
        tone="hand"
        label={`Finished by hand, on ${surface}`}
        title="Finished by hand"
        when="2m ago"
        foot="This task failed."
      >
        sam finished the work as <code>c41a9b2</code>. Fixed by hand.
      </Notice>
    ),
  },
  {
    name: "notice: found",
    draw: (surface) => (
      <Notice
        tone="found"
        label={`Found, on ${surface}`}
        title="Resolved by the factory"
        when="2m ago"
        foot="This task failed."
      >
        The work is on <code>main</code>.
      </Notice>
    ),
  },
  {
    name: "before anything happened",
    draw: (surface) => (
      <>
        <Strip
          label={`The runner is offline, on ${surface}`}
          title="The runner is offline."
          text="Queued tasks start when it is back."
        />
        <RequestCard
          from="Request from the automation"
          name="nightly-issues"
          about="issue 214"
          text={LONG}
        />
        <NothingYet title="Nothing has happened yet" text={LONG} />
        <QuietLine text="A reply can be written once a stage starts." />
        <PlainPill text="Queued" /> <PlainPill icon="check" text="Resolved" />{" "}
        <PlainPill good icon="hand" text="Finished by hand ·" code="c41a9b2" />
      </>
    ),
  },
  {
    name: "card over the columns",
    draw: (surface) => (
      <OverCard
        title={`Mark resolved, on ${surface}`}
        beside={<QuietMark icon="eye" text="Read only" />}
      >
        <Text look="note" text={LONG} />
      </OverCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // After the parts of Metrics, where it stood in the list.
  { id: "record", title: "Record", order: 396, states: RECORD_STATES },
];
