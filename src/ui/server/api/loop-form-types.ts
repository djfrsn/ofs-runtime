/** The answer of the route of the loop form (`loop-form.ts`). No field holds a path of this machine. */

export interface LoopFormResponse {
  now: string;
  /** The zone of the machine that runs the control room, and how far east of UTC it is now. */
  zone: { name: string; offsetMinutes: number };
  /** The blueprint's stages, and whether a task that a loop starts may enter there. */
  stages: { name: string; starts: boolean }[];
  /** The stage that proposes an improvement, for a loop that watches the log; absent: there is none. */
  proposing?: string;
  /** The scorers by their folder, with the stages each grades by name. */
  scorers: { name: string; stages: string[] }[];
  /** Why no file can be written for this factory from here. */
  problem?: string;
}
