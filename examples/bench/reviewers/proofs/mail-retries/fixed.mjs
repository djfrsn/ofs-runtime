/** Sends messages through a transport: an object with an async `deliver(message)`. */

const DEFAULT_RETRIES = 2;

/**
 * Sends `message`. A delivery that fails is tried again, at most `options.retries` times (2 when
 * it is not given); then the last error is thrown.
 */
export async function send(transport, message, options = {}) {
  const asked = Number.parseInt(options.retries, 10);
  const retries = Number.isNaN(asked) ? DEFAULT_RETRIES : asked;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await transport.deliver(message);
    } catch (error) {
      if (attempt >= retries) throw error;
    }
  }
}

/** Sends a payment order. A delivery that failed may have arrived, so it is never repeated. */
export function sendPayment(transport, order) {
  return send(transport, { kind: 'payment', ...order }, { retries: 0 });
}
