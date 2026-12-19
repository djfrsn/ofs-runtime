/**
 * The panels beside the diagram that come from the factory's files: whether this machine can run
 * the factory (and what is missing when it cannot), the workers, what `extends` resolved to, and
 * the validation diagnostics.
 */
import type {
  DiagnosticView,
  FactoryMapResponse,
  MapWorkerView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { Badge, CountBadge } from "../../kit/badge.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { cx } from "../../kit/cx.ts";
import { Icon } from "../../kit/icons.tsx";
import { Verbatim } from "../../kit/text.tsx";
import { SidePanel } from "./parts.tsx";
import { ReviewerPlan } from "./reviewers.tsx";
import { runsOn } from "./words.ts";

function Blocked(props: { readonly data: FactoryMapResponse }) {
  const r = props.data.readiness;
  return (
    <div data-slot="map-blocked" className="grid gap-xs">
      {r.renamed === undefined ? null : (
        <div>
          <p className="m-0">
            <strong>factory.yaml now names it {r.renamed.nowNamed}</strong>, but
            it is registered as {r.renamed.registeredAs}. Register it again from
            its folder:
          </p>
          <CommandBox command="ofs register <path-to-factory>" />
        </div>
      )}
      {r.unmappedRoles.map((role) => (
        <p key={`role:${role.role}`} className="m-0">
          <strong>Role {role.role} is not mapped</strong> — declared by{" "}
          {role.workers.join(", ")}. Add it to roles in $OFS_HOME/config.yaml
          (docs/review.md).
        </p>
      ))}
      {r.missingAdapters.map((a) => (
        <p key={`adapter:${a.adapter}`} className="m-0">
          <strong>No adapter {a.adapter}</strong> — used by{" "}
          {a.workers.join(", ")}. Add it under adapters in the machine config.
        </p>
      ))}
      {r.missingCheckouts.map((c) => (
        <div key={`checkout:${c.repository}`}>
          <p className="m-0">
            <strong>
              {c.reason === "gone"
                ? `The checkout of ${c.repository} is gone`
                : `No checkout for ${c.repository}`}
            </strong>
            {c.reason === "gone"
              ? " — the folder the machine config maps it to is not there any more."
              : ""}
          </p>
          <CommandBox command={c.command} />
        </div>
      ))}
      {r.other.map((text) => (
        <p key={`other:${text}`} className="m-0">
          {text}
        </p>
      ))}
    </div>
  );
}

export function Readiness(props: { readonly data: FactoryMapResponse }) {
  const ready = props.data.readiness.canRun;
  return (
    <SidePanel
      id="map-ready-title"
      tone={ready ? "plain" : "attention"}
      title={
        <span
          data-slot="map-readiness"
          data-ready={ready ? "true" : "false"}
          className={cx("min-w-0", !ready && "text-accent-ink")}
        >
          <Icon name={ready ? "check" : "error"} />{" "}
          {ready
            ? "This machine can run this factory"
            : "This machine cannot run this factory yet"}
        </span>
      }
    >
      {ready ? (
        <p className="m-0 text-muted">
          Every role is mapped, every adapter is known, and every repository has
          a checkout that is there.
        </p>
      ) : (
        <Blocked data={props.data} />
      )}
    </SidePanel>
  );
}

function Worker(props: { readonly worker: MapWorkerView }) {
  const w = props.worker;
  return (
    <li
      data-slot="map-worker"
      className="frame-t border-line py-xs first:border-t-0"
    >
      <div className="flex flex-wrap items-center gap-xs">
        <span className="font-mono font-semibold">{w.id}</span>
        {w.role === "foreman" ? <Badge>foreman</Badge> : null}
        {w.declaredRole === undefined ? null : (
          <Badge tone={w.roleMapped === false ? "accent" : "neutral"}>
            <Verbatim>{`role ${w.declaredRole}${w.roleMapped === false ? " · not mapped here" : ""}`}</Verbatim>
          </Badge>
        )}
        {w.local ? null : <Badge>shared</Badge>}
      </div>
      {w.reviewers === undefined ? (
        <p className="m-0 mt-3xs font-mono text-sm text-ink-2">{runsOn(w)}</p>
      ) : (
        <ReviewerPlan plan={w.reviewers} />
      )}
      {w.description === undefined ? null : (
        <p className="m-0 mt-3xs text-sm text-muted">{w.description}</p>
      )}
      {w.sharedBase === undefined ? null : (
        <p className="m-0 mt-3xs text-sm">
          extends <code className="font-mono">{w.sharedBase}</code>
        </p>
      )}
      <p className="m-0 mt-3xs text-sm text-muted">
        {w.runs.length > 0
          ? `runs ${w.runs.join(", ")}`
          : "runs nothing in this blueprint"}
      </p>
    </li>
  );
}

export function Workers(props: { readonly workers: readonly MapWorkerView[] }) {
  return (
    <SidePanel
      id="map-workers-title"
      title="Workers"
      count={{ n: props.workers.length, what: "workers" }}
    >
      <ul data-slot="map-workers" className="m-0 list-none p-0">
        {props.workers.map((w) => (
          <Worker key={w.id} worker={w} />
        ))}
      </ul>
    </SidePanel>
  );
}

export function FromExtends(props: { readonly data: FactoryMapResponse }) {
  const { components } = props.data;
  const imported = (props.data.blueprint?.stages ?? []).filter(
    (s) => s.importedFrom !== undefined,
  );
  const item = "my-2xs flex flex-wrap items-baseline gap-2xs break-all";
  return (
    <SidePanel
      id="map-extends-title"
      title="From extends"
      count={{ n: components.length, what: "shared components" }}
    >
      {components.length === 0 && imported.length === 0 ? (
        <p className="m-0 text-muted">
          Nothing in this factory comes from a shared component: every worker
          and every stage is written in its own folder.
        </p>
      ) : (
        <ul data-slot="map-components" className="m-0 list-none p-0">
          {components.map((c) => (
            <li key={`${c.kind}:${c.ref}`} className={item}>
              <Badge>{c.kind}</Badge>
              <code className="font-mono">{c.ref}</code>
              <span className="text-muted">resolved to</span>
              <code className="font-mono font-semibold">{c.version}</code>
              <span className="text-muted">from</span>
              <code className="font-mono">{c.source}</code>
            </li>
          ))}
          {imported.map((s) => (
            <li key={`stage:${s.name}`} className={item}>
              <Badge>stage</Badge>
              <code className="font-mono">{s.name}</code>
              <span className="text-muted">came from</span>
              <code className="font-mono">{s.importedFrom}</code>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}

/** A diagnostic's identity: nothing else names it, and the same one is never reported twice. */
function diagnosticKey(d: DiagnosticView): string {
  return [d.severity, d.code, d.file ?? "", d.pointer ?? "", d.message].join(
    "\n",
  );
}

export function DiagnosticList(props: {
  readonly diagnostics: readonly DiagnosticView[];
}) {
  return (
    <ul data-slot="map-diagnostics" className="m-0 mt-xs list-none p-0">
      {props.diagnostics.map((d) => (
        <li
          key={diagnosticKey(d)}
          data-slot="map-diagnostic"
          data-severity={d.severity}
          className="my-xs flex flex-wrap items-baseline gap-2xs break-words"
        >
          {d.severity === "error" ? (
            <Badge tone="accent" icon="error">
              error
            </Badge>
          ) : (
            <Badge tone="outline">warning</Badge>
          )}
          <code className="font-mono">{d.code}</code>
          <span>{d.message}</span>
          {d.file === undefined ? null : (
            <span className="font-mono text-sm text-muted">{`${d.file}${d.pointer ?? ""}`}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Diagnostics(props: {
  readonly diagnostics: readonly DiagnosticView[];
}) {
  const { diagnostics } = props;
  if (diagnostics.length === 0) return null;
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  return (
    <SidePanel
      id="map-diag-title"
      title={
        <>
          Validation
          <CountBadge count={diagnostics.length} what="diagnostics" />
          {errors > 0 ? (
            <Badge tone="accent" icon="error">
              {plural(errors, "error")}
            </Badge>
          ) : null}
        </>
      }
    >
      <DiagnosticList diagnostics={diagnostics} />
    </SidePanel>
  );
}
