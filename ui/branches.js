export function thread(question) {
  return {
    question,
    messages: [],
    draft: "",
    pending: "",
    error: "",
    usage: 0,
    estimate: false,
    handle: crypto.randomUUID(),
    partial: "",
    interrupted: "",
  };
}
export function workspace() {
  return {
    uid: crypto.randomUUID(),
    mode: "keyword",
    length: "medium",
    draft: "",
    prompt: "",
    batch: false,
    sources: [],
    save: false,
    fmt: "md",
    items: [],
    index: 0,
    running: false,
  };
}
export const active = (w) => w.items[w.index];
export function restoreSession(data, cfg) {
  const session = {
    ...workspace(),
    ...data,
    running: false,
    pinned: true,
    request: null,
    stop: false,
    items: (data.items || []).map((t) => ({
      ...thread(t.question),
      ...t,
      pending: "",
      partial: "",
    })),
  };
  const first = session.items[0]?.messages[0];
  if (first && session.mode === "vision") first.image = session.image;
  session.profile ||= active(session)?.profile || cfg.selected_api_profile;
  session.manual ??= !!cfg.manual_model;
  return session;
}
// Creating a branch is a local copy. Its first request is always explicit.
// Use a fresh identity for both the pin and the auto-export destination.
export function buildBranch(parent, source, answerIndex, edit, label) {
  if (
    !Number.isInteger(answerIndex) ||
    answerIndex % 2 !== 1 ||
    source.messages[answerIndex]?.role !== "assistant" ||
    source.messages[answerIndex - 1]?.role !== "user"
  )
    throw new RangeError("Invalid answer");
  const end = answerIndex + (edit ? -1 : 1);
  const draft = edit ? source.messages[answerIndex - 1].content : "";
  const name = source.messages[0].content;
  const result = Object.assign(workspace(), {
    mode: parent.mode,
    profile: parent.profile,
    manual: true,
    length: parent.length,
    fmt: parent.fmt,
    label,
    originDepth: end / 2,
    draft: end ? name : draft,
    sources: (parent.sources || []).map((note) => ({ ...note })),
  });
  if (parent.mode === "vision") {
    result.image = parent.image;
    result.compress = false;
  }
  if (parent.mode === "custom") {
    result.prompt = parent.prompt;
    result.promptName = parent.promptName;
  }
  if (end) {
    const item = thread(name);
    // Separate message objects keep each answer's DOM cache independent.
    item.messages = source.messages.slice(0, end).map((m) => ({ ...m }));
    item.draft = draft;
    item.profile = result.profile;
    result.items = [item];
  }
  return result;
}

export function searchChats(chats, query, limit = 80) {
  const needle = query.trim().toLowerCase();
  const hits = [];
  function add(chat, index, part, content, turn) {
    if (!content) return false;
    const offset = needle ? content.toLowerCase().indexOf(needle) : 0;
    if (offset < 0) return false;
    const start = Math.max(0, offset - 26);
    const end = Math.min(
      content.length,
      offset + Math.max(needle.length + 35, 76),
    );
    const snippet =
      (start ? "…" : "") +
      content.slice(start, end).replace(/\s+/g, " ") +
      (end < content.length ? "…" : "");
    hits.push({ chat, index, part, turn, snippet });
    return hits.length >= limit;
  }
  for (const chat of chats) {
    if (chat.label && add(chat, chat.index, "title", chat.label)) break;
    if (!chat.items.length) {
      if (add(chat, 0, "draft", chat.draft)) break;
      continue;
    }
    for (let index = 0; index < chat.items.length; index++) {
      const item = chat.items[index];
      if (!item.messages.length && add(chat, index, "question", item.question))
        return hits;
      if (!needle) {
        if (
          item.messages.length &&
          add(chat, index, "user", item.messages[0].content, 0)
        )
          return hits;
        continue;
      }
      for (let turn = 0; turn < item.messages.length; turn++) {
        const { role, content } = item.messages[turn];
        if (add(chat, index, role, content, turn)) return hits;
      }
      if (
        add(chat, index, "summary", item.summary) ||
        add(chat, index, "follow", item.draft) ||
        add(chat, index, "partial", item.interrupted)
      )
        return hits;
    }
  }
  return hits;
}
