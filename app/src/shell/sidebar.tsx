/** The sidebar: which factory, the search, the navigation, and who is here. */
import type { OverviewData } from "../data/reads.ts";
import { Icon } from "../kit/icon.tsx";
import { Menu } from "../kit/menu.tsx";
import { NavButton, NavLink } from "../kit/nav.tsx";
import { Badge, CountPill } from "../kit/pill.tsx";
import { MOST_COUNTED, type NavigationItem, wordsOf } from "./navigation.ts";
import "./sidebar.css";

export interface FactoryName {
  readonly id: string;
  readonly name: string;
}

/** Every factory of the overview, in its order; one that cannot be read is among them. */
export const factoriesOf = ({
  factories,
  problems,
}: OverviewData): readonly FactoryName[] => [...factories, ...problems];

const howMany = (count: number) =>
  count === 1 ? "1 factory" : `${count} factories`;

/** What the button of the switcher says: the factory, and how many there are. */
function switcherWords({ factory, data, failed }: SidebarProps) {
  if (data === undefined)
    return { label: "Factory", detail: failed ? "Unavailable" : "Loading" };
  const { length } = factoriesOf(data);
  const none = length === 0 ? "No factory" : "Choose a factory";
  return { label: factory?.name ?? none, detail: howMany(length) };
}

function Switcher(props: SidebarProps) {
  const { factory, data, rail, onFactory } = props;
  const words = switcherWords(props);
  const all = data === undefined ? [] : factoriesOf(data);
  const open = new Map(data?.factories.map((one) => [one.id, one.openGates]));
  return (
    <Menu
      label="Factory"
      value={factory?.id}
      onChoose={onFactory}
      choices={all.map(({ id, name }) => {
        const gates = open.get(id);
        return {
          value: id,
          label: name,
          // Two checkouts of one factory have one name.
          detail:
            all.filter((other) => other.name === name).length > 1
              ? id
              : undefined,
          end:
            gates === undefined ? (
              <Badge text="Unavailable" />
            ) : (
              gates > 0 && (
                <CountPill
                  count={gates}
                  label={gates === 1 ? "open gate" : "open gates"}
                  most={MOST_COUNTED}
                />
              )
            ),
        };
      })}
      trigger={
        <NavButton
          icon="factory"
          {...words}
          tip={`${words.label}, ${words.detail}`}
          rail={rail}
          disabled={all.length === 0}
          end={<Icon name="switch" />}
        />
      }
    />
  );
}

function Navigation(props: Pick<SidebarProps, "items" | "current" | "rail">) {
  const { items, current, rail } = props;
  return (
    <nav aria-label="Pages" className="shell-pages">
      <ul className="shell-list">
        {items.map((item) => (
          <li key={item.id}>
            <NavLink
              icon={item.icon}
              label={item.label}
              href={item.address}
              current={item.id === current}
              rail={rail}
              tip={wordsOf(item)}
              waiting={(item.count?.value ?? 0) > 0}
              end={
                item.count?.value !== undefined && (
                  <CountPill
                    count={item.count.value}
                    label={item.count.label}
                    most={MOST_COUNTED}
                  />
                )
              }
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The name of who is at the page; that it is not known, where the server does not say. */
function Actor({ data }: Pick<SidebarProps, "data">) {
  if (data === undefined) return <p className="shell-actor" />;
  if (data.actor === undefined)
    return <p className="shell-actor">Your name: unavailable</p>;
  return (
    <p className="shell-actor" title={data.actor.name}>
      Acting as <span className="shell-actor-name">{data.actor.name}</span>
    </p>
  );
}

interface SidebarProps {
  /** The factory whose pages these are. */
  readonly factory: FactoryName | undefined;
  /** Undefined until the server has answered. */
  readonly data: OverviewData | undefined;
  /** The server did not answer the last time it was asked. */
  readonly failed: boolean;
  readonly items: readonly NavigationItem[];
  /** The id of the item the reader is at. */
  readonly current: string | undefined;
  readonly rail: boolean;
  readonly onRail: () => void;
  readonly onFactory: (id: string) => void;
  readonly onSearch: () => void;
}

export function Sidebar(props: SidebarProps) {
  const { data, items, current, rail, onRail, onSearch } = props;
  return (
    <aside aria-label="Sidebar" className="shell-sidebar" data-rail={rail}>
      <Switcher {...props} />
      <NavButton
        icon="search"
        label="Search"
        rail={rail}
        aria-keyshortcuts="/"
        aria-haspopup="dialog"
        onClick={onSearch}
        end={<kbd className="shell-key">/</kbd>}
      />
      <Navigation items={items} current={current} rail={rail} />
      <NavButton
        icon="sidebar"
        label={rail ? "Expand the sidebar" : "Collapse the sidebar"}
        rail={rail}
        onClick={onRail}
      />
      <Actor data={data} />
    </aside>
  );
}
