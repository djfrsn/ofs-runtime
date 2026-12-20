/**
 * The agent processes of one `AcpAgentDriver`: one per adapter, workspace and model environment,
 * shared by every session with the same three. The pool also knows which tasks' turns each
 * process served, so the processes of a task can be stopped when a run of it ends: a process is
 * stopped when no task that used it is left (docs/harness.md, decision 379).
 */
import type { AcpAgentProcess } from "./acp-client.js";

export class AgentProcessPool {
  private readonly processes = new Map<string, Promise<AcpAgentProcess>>();
  /** The tasks whose turns each process served and that have not been closed since. */
  private readonly users = new Map<string, Set<string>>();

  /** The live process of `key`, started with `start` when there is none; `taskId` now uses it. */
  async get(
    key: string,
    taskId: string,
    start: () => Promise<AcpAgentProcess>,
  ): Promise<AcpAgentProcess> {
    let pending = this.processes.get(key);
    if (pending) {
      const existing = await pending.catch(() => undefined);
      if (existing && !existing.exited) {
        this.users.get(key)?.add(taskId);
        return existing;
      }
      if (this.processes.get(key) === pending) this.forget(key);
    }
    pending = start();
    this.processes.set(key, pending);
    this.users.set(key, new Set([taskId]));
    try {
      return await pending;
    } catch (error) {
      if (this.processes.get(key) === pending) this.forget(key);
      throw error;
    }
  }

  /** Stops every process only this task used. A process another task still uses keeps running. */
  async closeTask(taskId: string): Promise<void> {
    const closing: Promise<AcpAgentProcess>[] = [];
    for (const [key, users] of this.users) {
      if (!users.delete(taskId) || users.size > 0) continue;
      const pending = this.processes.get(key);
      this.forget(key);
      if (pending) closing.push(pending);
    }
    await closeAll(closing);
  }

  async close(): Promise<void> {
    const all = [...this.processes.values()];
    this.processes.clear();
    this.users.clear();
    await closeAll(all);
  }

  private forget(key: string): void {
    this.processes.delete(key);
    this.users.delete(key);
  }
}

async function closeAll(
  processes: readonly Promise<AcpAgentProcess>[],
): Promise<void> {
  await Promise.all(
    processes.map(async (p) => {
      try {
        await (await p).close();
      } catch {
        // the process never started
      }
    }),
  );
}
