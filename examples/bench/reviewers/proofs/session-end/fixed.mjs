import { randomUUID } from 'node:crypto';

/** Sessions of signed-in users, kept in a `Store`. */

/** How long a session lasts, in seconds: 30 minutes. */
const SESSION_LENGTH = 30 * 60;

/** Starts a session for `user` and returns its id. */
export function startSession(store, user) {
  const id = randomUUID();
  store.set(`session:${id}`, { user }, SESSION_LENGTH);
  return id;
}

/** The user of a session, or undefined when it has ended. */
export function sessionUser(store, id) {
  return store.get(`session:${id}`)?.user;
}

/** Ends a session: the user signed out. */
export function endSession(store, id) {
  store.delete(`session:${id}`);
}
