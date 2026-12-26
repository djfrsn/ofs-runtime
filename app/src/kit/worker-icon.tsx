/**
 * A worker's icon: one of the pixel icons of `worker-icons/`, or the worker's own picture. It is
 * always drawn as an image of a file, never as markup, so nothing in an owner's SVG can run.
 * Beside the worker's name it says nothing to a screen reader; alone it says that name, and never
 * the icon's.
 */
import type { WorkerIconName } from "../../../src/app/worker-icons.ts";
import analyst from "./worker-icons/analyst.svg";
import debuggerIcon from "./worker-icons/debugger.svg";
import designer from "./worker-icons/designer.svg";
import foreman from "./worker-icons/foreman.svg";
import implementer from "./worker-icons/implementer.svg";
import lifecycle from "./worker-icons/lifecycle.svg";
import oncall from "./worker-icons/oncall.svg";
import optimizer from "./worker-icons/optimizer.svg";
import planner from "./worker-icons/planner.svg";
import release from "./worker-icons/release.svg";
import researcher from "./worker-icons/researcher.svg";
import reviewer from "./worker-icons/reviewer.svg";
import security from "./worker-icons/security.svg";
import tester from "./worker-icons/tester.svg";
import triage from "./worker-icons/triage.svg";
import robot from "./worker-icons/worker.svg";
import writer from "./worker-icons/writer.svg";
import "./worker-icon.css";

const FILES = {
  foreman,
  lifecycle,
  researcher,
  planner,
  designer,
  implementer,
  reviewer,
  tester,
  debugger: debuggerIcon,
  security,
  writer,
  release,
  triage,
  analyst,
  optimizer,
  oncall,
  worker: robot,
} satisfies Record<WorkerIconName, string>;

const BY_NAME = new Map<string, string>(Object.entries(FILES));

/** What is drawn for a worker. */
export interface WorkerLook {
  /** The name of an icon; one this page does not have is drawn as the robot. */
  readonly icon: string;
  /** The address of the worker's own picture on this server, drawn in place of the icon. */
  readonly picture?: string | undefined;
}

/** Whether the robot is drawn for it, which says nothing of which worker it is. */
export const isRobot = ({ icon, picture }: WorkerLook) =>
  picture === undefined && (icon === "worker" || !BY_NAME.has(icon));

export const WorkerIcon = (props: {
  readonly look: WorkerLook;
  /** The icons are drawn on a grid of 16: at any other size their pixels would blur. */
  readonly size: 16 | 32 | 48 | 64;
  /** The worker's name, where it does not stand beside the icon. */
  readonly alone?: string;
}) => {
  const { icon, picture } = props.look;
  const known = BY_NAME.has(icon) ? icon : "worker";
  return (
    <img
      className="kit-worker-icon"
      data-icon={picture === undefined ? known : "own"}
      src={picture ?? BY_NAME.get(known)}
      width={props.size}
      height={props.size}
      alt={props.alone ?? ""}
    />
  );
};
