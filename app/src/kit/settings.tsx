/**
 * A page of settings: sections in a column with the way to each beside them, a setting as a row
 * (what it is, a line about it, and at its end what it is set to), facts line under line, and the
 * controls of what the control room cannot change yet: each shows what is so now and is off.
 */
import { type ReactNode, useId } from "react";
import { Icon, type IconName } from "./icon.tsx";
import "./settings.css";
import { Tooltip } from "./tooltip.tsx";

const NOT_BUILT = "Not built yet";

interface NavItem {
  readonly label: string;
  /** The address of the section alone. */
  readonly to: string;
  /** The page shows this section alone. */
  readonly current?: boolean;
}

/** The sections, and beside them the way to each. */
export const Settings = (props: {
  /** What the sections are of: over the list of them. */
  readonly navTitle: string;
  readonly nav: readonly NavItem[];
  /** It stands under tabs, which leave room over what they show. */
  readonly under?: "tabs";
  readonly children: ReactNode;
}) => (
  <div className="ofs-set" data-under={props.under}>
    <div className="ofs-set-main">{props.children}</div>
    <nav className="ofs-set-nav" aria-label={props.navTitle}>
      <p className="ofs-set-nav-title">{props.navTitle}</p>
      <ul className="ofs-set-nav-list">
        {props.nav.map(({ label, to, current = false }) => (
          <li key={to}>
            <a
              className="ofs-set-nav-item"
              href={to}
              aria-current={current ? "true" : undefined}
              title={label}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  </div>
);

export function SettingsSection(props: {
  readonly title: string;
  /**
   * The name of the region, where its title alone is the name of another on the page: the
   * frame's region of toasts is "Notifications" too.
   */
  readonly name?: string;
  /** One line about all of it. */
  readonly lead?: ReactNode;
  readonly children?: ReactNode;
}) {
  const id = useId();
  const named =
    props.name === undefined
      ? { "aria-labelledby": id }
      : { "aria-label": props.name };
  return (
    <section className="ofs-set-section" {...named}>
      <h2 id={id} className="ofs-set-title">
        {props.title}
      </h2>
      {props.lead !== undefined && <p className="ofs-set-lead">{props.lead}</p>}
      <div className="ofs-set-body">{props.children}</div>
    </section>
  );
}

/** One setting. What stands at its end is its value or the control of it. */
export const Setting = (props: {
  readonly label: string;
  /** The label is an identifier: the name of an agent. */
  readonly mono?: boolean;
  readonly under?: ReactNode;
  /** Before its words, on their middle: the box with an agent's mark. */
  readonly before?: ReactNode;
  readonly children?: ReactNode;
}) => (
  <div
    className="ofs-setting"
    data-before={props.before === undefined ? undefined : true}
  >
    {props.before}
    <div className="ofs-setting-words" data-mono={props.mono}>
      <span className="ofs-setting-name">{props.label}</span>
      {props.under !== undefined && (
        <span className="ofs-setting-under">{props.under}</span>
      )}
    </div>
    {props.children !== undefined && (
      <div className="ofs-setting-end">{props.children}</div>
    )}
  </div>
);

/** A line that names what stands under it: cards, a command, a list. */
export const SettingBlock = (props: {
  readonly label?: string;
  /** More room over it, after rows. */
  readonly gap?: "large";
  readonly children: ReactNode;
}) => (
  <>
    {props.label !== undefined && (
      <p className="ofs-setting-over" data-gap={props.gap}>
        {props.label}
      </p>
    )}
    <div
      className="ofs-setting-block"
      data-gap={props.label === undefined ? props.gap : undefined}
    >
      <div className="ofs-setting-stack">{props.children}</div>
    </div>
  </>
);

/** A quiet sentence under a setting or a block. */
export const SettingNote = (props: { readonly children: ReactNode }) => (
  <p className="ofs-setting-note">{props.children}</p>
);

/** A word of a command or of a file, in a sentence. */
export const SettingCode = (props: { readonly text: string }) => (
  <code className="ofs-set-code">{props.text}</code>
);

/** What a setting is set to, as words. A state has its mark before the word, never its colour alone. */
export const SettingValue = (props: {
  readonly text: string;
  /** The text with the identifiers of what it names, as its title. */
  readonly known?: string;
  /** `mono` an identifier, `strong` what is so now, `quiet` what is not known. */
  readonly look?: "mono" | "strong" | "quiet";
  readonly state?: "ok" | "warn" | "fail";
  readonly icon?: IconName;
  /** A dot before it: lit when it is so. */
  readonly dot?: boolean;
}) => (
  <span
    className="ofs-setting-value"
    title={props.known}
    data-look={props.look}
    data-state={props.state}
  >
    {props.dot !== undefined && (
      <span
        className="ofs-setting-dot"
        data-on={props.dot}
        aria-hidden="true"
      />
    )}
    {props.icon !== undefined && <Icon name={props.icon} size="small" />}
    <span>{props.text}</span>
  </span>
);

/** A word beside a value: where it comes from. */
export const SettingBadge = (props: { readonly text: string }) => (
  <span className="ofs-setting-badge">{props.text}</span>
);

interface Fact {
  readonly label: string;
  readonly value: ReactNode;
  /** The value is an identifier. */
  readonly mono?: boolean;
  /** A quiet line under the value. */
  readonly under?: string;
}

/** Facts, line under line; as `about` each as high as a row, with the line under it. */
export const SettingFacts = (props: {
  /** A quiet word over them. */
  readonly title?: string;
  readonly look?: "about";
  readonly facts: readonly Fact[];
}) => (
  <div>
    {props.title !== undefined && (
      <p className="ofs-set-facts-title">{props.title}</p>
    )}
    <dl className="ofs-set-facts" data-look={props.look}>
      {props.facts.map(({ label, value, mono = false, under }) => (
        <div key={label} className="ofs-set-fact">
          <dt>{label}</dt>
          <dd>
            <span className={mono ? "ofs-set-fact-mono" : undefined}>
              {value}
            </span>
            {under !== undefined && (
              <span className="ofs-set-fact-under">{under}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  </div>
);

/** A list under a setting: a name each, and at its end what is so of it. */
export const SettingList = (props: {
  /** What the list is of, for who does not see where it stands. */
  readonly label: string;
  readonly items: readonly {
    readonly name: string;
    readonly end: ReactNode;
  }[];
}) => (
  <ul className="ofs-set-list" aria-label={props.label}>
    {props.items.map(({ name, end }) => (
      <li key={name}>
        <span className="ofs-set-list-name">{name}</span>
        {end}
      </li>
    ))}
  </ul>
);

const CanCard = (props: {
  readonly title: string;
  readonly can: boolean;
  readonly items: readonly string[];
}) => (
  <div className="ofs-set-can" data-can={props.can}>
    <p className="ofs-set-can-title">{props.title}</p>
    <ul className="ofs-set-can-list" aria-label={props.title}>
      {props.items.map((item) => (
        <li key={item}>
          <Icon name={props.can ? "check" : "close"} size="small" />
          {item}
        </li>
      ))}
    </ul>
  </div>
);

/** What something can do and what it cannot, side by side. */
export const CanCards = (props: {
  /** Who: "A session". */
  readonly who: string;
  readonly can: readonly string[];
  readonly cannot: readonly string[];
}) => (
  <div className="ofs-set-cards">
    <CanCard title={`${props.who} can`} can items={props.can} />
    <CanCard title={`${props.who} can't`} can={false} items={props.cannot} />
  </div>
);

interface OffProps {
  /** What it would set, read to who does not see where it stands. */
  readonly about: string;
}

/** A switch that cannot be worked yet. `on` is how it is now; without it, it is not known. */
export const OffSwitch = (props: OffProps & { readonly on?: boolean }) => (
  <Tooltip text={NOT_BUILT}>
    <button
      type="button"
      role="switch"
      className="ofs-set-off ofs-set-switch"
      aria-checked={props.on ?? false}
      aria-disabled
      aria-label={props.about}
    />
  </Tooltip>
);

/** A list to choose from that cannot be opened yet, with what is chosen now. */
export const OffSelect = (
  props: OffProps & { readonly value: string; readonly size?: "small" },
) => (
  <Tooltip text={NOT_BUILT}>
    <button
      type="button"
      className="ofs-set-off ofs-set-select"
      data-size={props.size}
      aria-disabled
    >
      <span className="ofs-set-select-text">{props.value}</span>
      <Icon name="open" size="small" />
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);

/** A number with a step down and a step up that cannot be taken yet. The number is real. */
export const OffStepper = (props: OffProps & { readonly value: number }) => (
  <span className="ofs-set-stepper" role="group" aria-label={props.about}>
    <Tooltip text={NOT_BUILT}>
      <button
        type="button"
        className="ofs-set-off ofs-set-step"
        aria-disabled
        aria-label="One fewer"
      >
        <Icon name="less" size="small" />
      </button>
    </Tooltip>
    <span className="ofs-set-stepper-value">
      {props.value.toLocaleString("en-US")}
    </span>
    <Tooltip text={NOT_BUILT}>
      <button
        type="button"
        className="ofs-set-off ofs-set-step"
        aria-disabled
        aria-label="One more"
      >
        <Icon name="add" size="small" />
      </button>
    </Tooltip>
  </span>
);

/**
 * The ways of one thing as cards. None can be chosen here yet; `chosen` is the way it is now,
 * where the control room knows it.
 */
export const OffOptions = (props: {
  /** The question the options answer. */
  readonly legend: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly detail: string;
  }[];
  readonly chosen?: string | undefined;
}) => (
  <div className="ofs-set-options" role="radiogroup" aria-label={props.legend}>
    {props.options.map(({ value, label, detail }) => (
      <Tooltip key={value} text={NOT_BUILT}>
        <button
          type="button"
          role="radio"
          className="ofs-set-off ofs-set-option"
          aria-checked={value === props.chosen}
          aria-disabled
        >
          <span className="ofs-set-option-mark" aria-hidden="true" />
          <span className="ofs-set-option-words">
            <span className="ofs-set-option-name">{label}</span>
            <span className="ofs-set-option-detail">{detail}</span>
          </span>
        </button>
      </Tooltip>
    ))}
  </div>
);
