import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** The fields of a factory that decide where its state lives. */
export interface FactoryIdentity {
  name: string;
  /** Absolute path of the factory root. */
  root: string;
}

/** `$OFS_HOME`, default `~/.ofs`. Read from the environment each time it is called. */
export function ofsHome(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.OFS_HOME;
  return fromEnv && fromEnv.trim() !== '' ? resolve(fromEnv) : join(homedir(), '.ofs');
}

/** Lowercase `[a-z0-9-]` slug, never empty, at most 40 characters. */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug === '' ? 'factory' : slug;
}

/** Factory id: slug of the name plus a short hash of the factory's absolute path. */
export function factoryId(factory: FactoryIdentity): string {
  const hash = createHash('sha256').update(resolve(factory.root)).digest('hex').slice(0, 8);
  return `${slugify(factory.name)}-${hash}`;
}

export interface FactoryPaths {
  home: string;
  id: string;
  /** `$OFS_HOME/factories/<id>` */
  dir: string;
  /** `$OFS_HOME/factories/<id>/state.db` */
  stateDb: string;
  /** `$OFS_HOME/factories/<id>/workspaces` */
  workspaces: string;
}

export function factoryPaths(factory: FactoryIdentity, env: NodeJS.ProcessEnv = process.env): FactoryPaths {
  const home = ofsHome(env);
  const id = factoryId(factory);
  const dir = join(home, 'factories', id);
  return { home, id, dir, stateDb: join(dir, 'state.db'), workspaces: join(dir, 'workspaces') };
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** `$OFS_HOME/factories/<id>/workspaces/<task>`. Rejects task ids that could escape the folder. */
export function taskWorkspacePath(paths: FactoryPaths, taskId: string): string {
  if (!SAFE_ID.test(taskId)) throw new Error(`invalid task id: ${JSON.stringify(taskId)}`);
  return join(paths.workspaces, taskId);
}
