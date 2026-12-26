import { tr } from "./lang";
import { api, toast } from "./view";
export { thread, workspace, active } from "./branches";
export const title = (w) =>
  w.label || w.items[0]?.question || w.draft.trim() || tr("新会话");
export function splitQuestions(text) {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*•]+\s+|•|[0-9]+(?:[)）、]|\.(?!\d)))\s*/, "")
        .trim(),
    )
    .filter(Boolean);
}
// Guard writes across page changes. A double click should never produce two
// local files, and the destination must stay fixed until a write completes.
const writes = new WeakSet();
// The user can still change autosave while waiting for the model. Only the
// short local write is locked. Notify whichever view is currently mounted.
export const writeEvents = new EventTarget();
export const saving = (session) =>
  session.items.some((item) => writes.has(item));
async function write(item, task) {
  if (writes.has(item)) throw Error(tr("正在保存，请稍候"));
  writes.add(item);
  try {
    writeEvents.dispatchEvent(new Event("change"));
    return await task();
  } finally {
    writes.delete(item);
    writeEvents.dispatchEvent(new Event("change"));
  }
}
export function exportItem(w, t, mode, auto = false, quiet = false) {
  return write(t, () => exportText(w, t, mode, auto, quiet));
}
function localReferences(w) {
  return w.sources?.length
    ? { references: w.sources.map((item) => item.key) }
    : {};
}
async function exportText(w, t, mode, auto, quiet) {
  const turns = t.messages.length;
  const key = await api(
    "export",
    t.messages.map(({ content, role, model }, index) => ({
      content,
      role,
      model,
      ...(!index && mode === "full" ? localReferences(w) : {}),
    })),
    mode,
    w.fmt,
    auto ? t.handle : "",
  );
  if (!auto && !quiet) toast(tr("已保存 · ") + key);
  t.file = key;
  if (auto) t.autoFile = key;
  if (mode === "full") {
    t.autoFailed = false;
    t.savedFile = key;
    t.savedTurns = turns;
  }
  return key;
}
export function saveSummary(t, w) {
  return write(t, () => exportSummary(t, w));
}
async function exportSummary(t, w) {
  const answer = {
    role: "assistant",
    model: t.summaryModel,
    content: t.summary,
  };
  t.summaryFile = await api(
    "export",
    [
      { role: "user", content: t.messages[0].content, ...localReferences(w) },
      answer,
    ],
    "summary",
    "md",
    "",
  );
  toast(tr("总结已保存 · ") + t.summaryFile);
}
export async function execute(
  w,
  items,
  name,
  notify,
  summary = false,
  stream = false,
) {
  if (w.running) return;
  w.running = true;
  w.stop = false;
  w.pause = false;
  w.remaining = items.length;
  if (w.batch) w.blocked = null;
  try {
    for (const t of items) {
      if (w.stop || w.pause) break;
      w.remaining--;
      const uid = crypto.randomUUID();
      w.request = uid;
      const kind = summary
        ? "AI总结"
        : t.messages.length
          ? "追问"
          : w.batch
            ? "批量问答"
            : "提问";
      const query = t.messages.length ? t.draft.trim() : t.question;
      const messages = summary
        ? t.messages
        : [
            ...t.messages,
            {
              role: "user",
              content: query,
              ...(!t.messages.length && w.mode === "vision"
                ? { image: w.image }
                : {}),
            },
          ];
      t.pending = kind;
      t.error = "";
      t.partial = "";
      t.interrupted = "";
      t.start = Date.now();
      t.profile = name;
      t.position = null;
      t.followLiveTail = false;
      notify(w, false, t);
      let offset = 0,
        polling = false,
        finished = false;
      const interval =
        stream &&
        setInterval(async () => {
          if (polling) return;
          polling = true;
          try {
            const update = await api("progress", uid, offset);
            if (
              finished ||
              (!update && offset) ||
              (offset && update?.length === 0)
            )
              return;
            const text =
              typeof update === "string"
                ? update
                : (update.offset === 0 ? "" : t.partial) + update.delta;
            offset = typeof update === "string" ? 0 : update.length;
            if (!finished && text !== t.partial) {
              const previous = t.partial;
              t.partial = text;
              notify(
                w,
                true,
                t,
                typeof update === "string"
                  ? !text.startsWith(previous)
                  : update.offset === 0,
              );
            }
          } catch {
          } finally {
            polling = false;
          }
        }, 240);
      try {
        const r = await api(
          "ask",
          uid,
          name,
          {
            mode: w.mode,
            length: w.length,
            custom_prompt: w.mode === "custom" ? w.prompt : "",
            ...(!summary && w.sources?.length
              ? { sources: w.sources.map((x) => x.text) }
              : {}),
          },
          messages.map(({ role, content, image }) => ({
            role,
            content,
            ...(image && !summary ? { image } : {}),
          })),
          kind,
        );
        w.request = null;
        if (r.partial) t.partial = r.partial;
        if (r.usage) {
          t.usage += r.usage.total || 0;
          t.estimate ||= r.usage.estimated;
        }
        if (w.stop) throw Error("已中止");
        if (r.error) {
          if (w.batch && r.pause_batch && w.remaining > 0) {
            w.pause = true;
            w.blocked = t;
          }
          throw Error(r.error);
        }
        const answer = {
          role: "assistant",
          content: r.answer,
          model: r.model,
          seconds: r.seconds,
          usage: r.usage,
        };
        if (summary) {
          t.summaryModel = r.model;
          t.summary = r.answer;
          t.summaryTurns = t.messages.length;
          t.summaryFile = "";
          try {
            await saveSummary(t, w);
          } catch (e) {
            toast(tr("总结保存失败 · ") + e.message);
          }
        } else {
          t.messages = [...messages, answer];
          if (w.mode === "vision") delete w.originalImage;
          t.graphic = null;
          if (t.summaryFile || !t.summary) {
            t.summary = "";
            t.summaryFile = "";
          }
          t.draft = "";
          if (w.save) {
            try {
              await exportItem(w, t, "full", true);
            } catch (err) {
              t.autoFailed = true;
              toast(tr("自动保存失败 · ") + err.message);
            }
          }
        }
        if (r.warning) toast(r.warning);
      } catch (e) {
        t.error = w.stop ? "已中止" : e.message;
        t.interrupted = t.partial;
        t.retryKind = kind;
      } finally {
        w.request = null;
        finished = true;
        clearInterval(interval);
        t.pending = "";
        t.partial = "";
        if (!w.stop && t !== items.at(-1)) notify(w, false, t);
      }
    }
  } finally {
    w.running = false;
    w.remaining = 0;
    w.pause = false;
    notify(w);
  }
}
