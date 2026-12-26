/** One row of what happened to a task, of whichever source (`rows.ts`). */
import type { TaskCheckpointsData } from "./checkpoint-read.ts";
import type { ClosedGateData } from "./closed-gates.tsx";
import type { LineFact } from "../../kit/line-facts.tsx";
import type { MessageProps } from "../../kit/message.tsx";
import type { ShownRisk } from "../../kit/risk-mark.tsx";
import type { WorkEnd } from "../../kit/attempt-line.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { FindingsData } from "./guarantee-reads.ts";
import type {
  AnsweredGateData,
  HoldData,
  ResolvedData,
  NearMatchStepData,
  StepInData,
  VisitData,
} from "./reads.ts";

interface Worker {
  readonly name: string;
  /** Of several in the visit: its place among them, from 1. */
  readonly place?: number;
  /** Which of those of its name it is, from 2. */
  readonly again?: number | undefined;
  readonly end: StageEnd;
}

/** One attempt of a visit, as its line says it. */
export interface AttemptRow {
  readonly attempt: number;
  readonly end: WorkEnd;
  readonly words: string;
  readonly took?: string | undefined;
  readonly code?: string | undefined;
  readonly detail?: string | undefined;
  readonly facts?: readonly LineFact[] | undefined;
  /** The event that keeps what its failed check printed. */
  readonly output?: string | undefined;
}

/** One row of the list. */
export type Entry =
  | {
      readonly kind: "worked";
      readonly id: string;
      readonly text: string;
      /** The visit it is of: its place among the task's visits, from 1. */
      readonly n: number;
    }
  | {
      readonly kind: "stage";
      readonly id: string;
      /** The visit it is of, from 1; a stage that has not begun has none. */
      readonly n?: number;
      readonly name: string;
      /** Which visit of its stage it is, from 1. */
      readonly visit?: number;
      /** The one thing its row says. */
      readonly words: string;
      /** The same without its time, while the stage is open: the line over it says that. */
      readonly brief?: string;
      /** What else is known of it, for the card of its words. */
      readonly facts?: readonly LineFact[];
      /** The task is at work in it: it says what happens now in place of its words. */
      readonly live?: true;
      /** Its time goes on, and is counted after its words. */
      readonly counts?: true;
      readonly end: StageEnd;
      /** How risky the change is, on the row of its review. */
      readonly risk?: ShownRisk;
      /** A review was recorded in it, whatever its name is. */
      readonly reviewed?: true;
    }
  /** A line that opens to the task's acceptance criteria, where they came or changed. */
  | { readonly kind: "criteria"; readonly id: string; readonly text: string }
  /** What a visit did beyond its one line (`course-fold.ts`). */
  | { readonly kind: "course"; readonly id: string; readonly visit: CoursePart }
  | {
      readonly kind: "workers";
      readonly id: string;
      /** The visit they worked in: its place among the task's visits, from 1. */
      readonly n: number;
      readonly visit: VisitData;
      readonly workers: readonly Worker[];
      readonly attempts: readonly AttemptRow[];
    }
  /** A commit that looked like the task's work, or a no to one (`looks-finished.tsx`). */
  | {
      readonly kind: "near-match";
      readonly id: string;
      readonly step: NearMatchStepData;
    }
  /** What somebody did to the task from outside the factory (`stepped-in.tsx`). */
  | { readonly kind: "step-in"; readonly id: string; readonly step: StepInData }
  | {
      readonly kind: "resolved";
      readonly id: string;
      readonly resolved: ResolvedData;
    }
  | {
      readonly kind: "answered";
      readonly id: string;
      readonly name: string;
      readonly answer: string;
      /** Who gave it, when, and how long it waited. */
      readonly facts: readonly LineFact[];
      /** The note written with it, as Markdown. */
      readonly note?: string | undefined;
      readonly gate: AnsweredGateData;
    }
  /** A message to a worker, at the time it was sent, and whether it arrived. */
  | ({
      readonly kind: "message";
      readonly id: string;
      /** No completed turn has carried it, and the task goes on: it stands over the box. */
      readonly onItsWay: boolean;
    } & Pick<MessageProps, "text" | "from" | "to" | "stand" | "state" | "more">)
  /** The last run of the checks of the application's guarantees (`guarantees.tsx`). */
  | {
      readonly kind: "guarantees";
      readonly id: string;
      readonly run: FindingsData;
    }
  | { readonly kind: "hold"; readonly id: string; readonly hold: HoldData }
  | {
      readonly kind: "closed";
      readonly id: string;
      readonly gate: ClosedGateData;
    }
  /** A gate an earlier answer approved ahead (`checkpoints.tsx`). */
  | {
      readonly kind: "approved-ahead";
      readonly id: string;
      readonly gate: TaskCheckpointsData["preApproved"][number];
    }
  /** A checkpoint the task went past, and why it did not stop there. */
  | {
      readonly kind: "passed";
      readonly id: string;
      readonly name: string;
      readonly words: string;
    }
  | {
      readonly kind: "event";
      readonly id: string;
      readonly icon: "cross" | "check" | "info" | "clock";
      readonly text: string;
      readonly fail?: boolean;
      /** The plugin it is from, when it is not the control room's own. */
      readonly from?: string;
    };
