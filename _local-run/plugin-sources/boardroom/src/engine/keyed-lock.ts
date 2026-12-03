/** In-process serialization: the host runs one worker per plugin.
 * Lock order is room -> round; round operations never acquire a room lock.
 * Model execution stays outside admission locks. Persistent database guards
 * remain authoritative for idempotency and recovery after a restart.
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();
  async run<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const result = (this.tails.get(key) ?? Promise.resolve()).then(operation);
    const tail = result.then(
      () => {},
      () => {},
    );
    this.tails.set(key, tail);
    try {
      return await result;
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
const rooms = new KeyedLock();
const rounds = new KeyedLock();
export const roomLock = <T>(key: string, operation: () => Promise<T>) =>
  rooms.run(key, operation);
export const withRoundLock = <T>(
  companyId: string,
  roundId: string,
  operation: () => Promise<T>,
) => rounds.run(companyId + ":" + roundId, operation);
