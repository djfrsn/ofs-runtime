import type { SessionRecord, SessionTable } from '../model/types.js';

/** An in-memory `SessionTable` for tests and one-off runs. The state store implements the persistent one. */
export class MemorySessionTable implements SessionTable {
  private readonly records = new Map<string, SessionRecord>();

  get(sessionKey: string): SessionRecord | undefined {
    const record = this.records.get(sessionKey);
    return record ? { ...record } : undefined;
  }

  put(record: SessionRecord): void {
    this.records.set(record.sessionKey, { ...record });
  }

  delete(sessionKey: string): void {
    this.records.delete(sessionKey);
  }
}
