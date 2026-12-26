// Only these values belong to a pinned conversation. Stream fragments, errors,
// generated previews, request IDs and the scroll position live in memory only.
const sessionFields = [
  "uid",
  "label",
  "profile",
  "manual",
  "mode",
  "length",
  "fmt",
  "save",
  "batch",
  "index",
  "draft",
  "originDepth",
];
const itemFields = [
  "question",
  "handle",
  "profile",
  "draft",
  "usage",
  "estimate",
  "file",
  "autoFile",
  "savedFile",
  "savedTurns",
  "autoFailed",
  "summary",
  "summaryModel",
  "summaryFile",
  "summaryTurns",
];
function pick(src, fields) {
  return Object.fromEntries(
    fields
      .filter((key) => src[key] !== undefined)
      .map((key) => [key, src[key]]),
  );
}
export function snapshot(session) {
  const data = pick(session, sessionFields);
  if (data.mode === "custom")
    Object.assign(data, pick(session, ["prompt", "promptName"]));
  if (data.mode === "vision")
    Object.assign(data, pick(session, ["image", "compress"]));
  if (data.mode === "description" && session.sources?.length)
    data.sources = session.sources.map((note) =>
      pick(note, ["key", "text", "clipped"]),
    );
  // Messages are immutable in sessions.js. Only take a reference here. The
  // latest pending write is the only one that goes across the native bridge.
  data.items = session.items.map((item) => ({
    ...pick(item, itemFields),
    messages: item.messages,
  }));
  return data;
}
function wireState(data) {
  if (!data) return null;
  return {
    ...data,
    items: data.items.map((t) => ({
      ...t,
      messages: t.messages.map((msg) =>
        pick(msg, ["role", "content", "model", "seconds", "usage"]),
      ),
    })),
  };
}
function equalRecord(a, b) {
  if (a === b) return true;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(
      (k) =>
        a[k] === b[k] ||
        (Array.isArray(a[k]) &&
          Array.isArray(b[k]) &&
          a[k].length === b[k].length &&
          a[k].every((item, i) => equalRecord(item, b[k][i]))),
    )
  );
}
export function createPinStore(write, onError) {
  const queue = new Map();
  function save(uid, state) {
    let slot = queue.get(uid);
    if (
      slot &&
      (state === slot.state ||
        (state && slot.state && equalRecord(state, slot.state)))
    )
      return slot.task;
    if (!slot) {
      slot = {};
      queue.set(uid, slot);
    }
    slot.state = state;
    if (slot.task) return slot.task;
    // A single writer per chat. A newer state supersedes any waiting edits.
    slot.task = Promise.resolve().then(async () => {
      try {
        for (;;) {
          const target = slot.state;
          try {
            await write(uid, wireState(target));
          } catch (error) {
            if (slot.state !== target) continue;
            throw error;
          }
          if (slot.state === target) break;
        }
        if (!slot.state) queue.delete(uid);
      } catch (error) {
        queue.delete(uid);
        throw error;
      } finally {
        slot.task = null;
      }
    });
    slot.task.catch(onError);
    return slot.task;
  }
  const persist = (session) =>
    session.pinned ? save(session.uid, snapshot(session)) : undefined;
  async function flushPins(sessions) {
    for (const s of sessions) persist(s);
    await Promise.all([...queue.values()].map((entry) => entry.task));
  }
  return {
    persist,
    remove: (uid) => save(uid, null),
    forget: (uid) => queue.delete(uid),
    flushPins,
  };
}
