/**
 * A tiny in-page signal from the composer to the transcript: "a Message was just saved in this
 * Room, fetch the newest ones now". The live `room.changed` event does the same for other tabs,
 * but it may be late or off, and a sender should see their own Message at once.
 */
type Listener = () => void;
// Maintained UI source. Build directly; do not patch compiled output.
var listeners = new Map();
function onMessagePosted(roomId: string, listener: Listener): () => void {
  const set = listeners.get(roomId) ?? new Set();
  set.add(listener);
  listeners.set(roomId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(roomId);
  };
}
function announceMessagePosted(roomId: string): void {
  for (const listener of [...(listeners.get(roomId) ?? [])]) listener();
}
export { listeners, onMessagePosted, announceMessagePosted };
