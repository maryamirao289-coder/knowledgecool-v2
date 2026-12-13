import {
  createIcons,
  BookOpen,
  Layers,
  Plus,
  Library,
  SlidersHorizontal,
  Settings,
  Sparkles,
  AlignLeft,
  ArrowUp,
  X,
  Trash2,
  FolderOpen,
  FolderPlus,
  Tag,
  Search,
  Copy,
  Download,
  Clock3,
  Cpu,
  Activity,
  Zap,
  Code2,
  Sun,
  Moon,
  PanelLeft,
  RotateCw,
  FolderInput,
  Lightbulb,
  ChartNoAxesColumn,
  LoaderCircle,
  RefreshCw,
  ListTree,
  Save,
  Send,
  Files,
  Eye,
  CircleStop,
  MessageCircle,
  Braces,
  Hash,
  PenLine,
} from "lucide";
const symbols = {
  BookOpen,
  Layers,
  Plus,
  Library,
  SlidersHorizontal,
  Settings,
  Sparkles,
  AlignLeft,
  ArrowUp,
  X,
  Trash2,
  FolderOpen,
  FolderPlus,
  Tag,
  Search,
  Copy,
  Download,
  Clock3,
  Cpu,
  Activity,
  Zap,
  Code2,
  Sun,
  Moon,
  PanelLeft,
  RotateCw,
  FolderInput,
  Lightbulb,
  ChartNoAxesColumn,
  LoaderCircle,
  RefreshCw,
  ListTree,
  Save,
  Send,
  Files,
  Eye,
  CircleStop,
  MessageCircle,
  Braces,
  Hash,
  PenLine,
};
export function icons() {
  createIcons({ icons: symbols, attrs: { "stroke-width": 1.8 } });
  document
    .querySelectorAll("svg[data-lucide]")
    .forEach((icon) => icon.removeAttribute("data-lucide"));
}
export const $ = (s) => document.querySelector(s);
export const esc = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const i = (name) => (name ? '<i data-lucide="' + name + '"></i>' : "");
export function button(
  action,
  icon,
  label = "",
  cls = "",
  title = "",
  value = "",
) {
  return (
    '<button class="' +
    cls +
    '" data-act="' +
    action +
    '" data-val="' +
    esc(value) +
    '" title="' +
    esc(title || label) +
    '">' +
    i(icon) +
    esc(label) +
    "</button>"
  );
}
export function options(obj, value) {
  return Object.entries(obj)
    .map(
      ([key, label]) =>
        '<option value="' +
        esc(key) +
        '" ' +
        (key === value ? "selected" : "") +
        ">" +
        esc(label) +
        "</option>",
    )
    .join("");
}
export const identity = (arr) => Object.fromEntries(arr.map((v) => [v, v]));
let timer;
export function toast(text) {
  clearTimeout(timer);
  const t = $("#toast");
  t.innerText = text;
  t.classList.add("show");
  timer = setTimeout(() => t.classList.remove("show"), 3500);
}
export const api = (name, ...args) => window.pywebview.api[name](...args);
export const num = (n) => Number(n || 0).toLocaleString("en-US");
export const date = (t) =>
  new Date(t * 1000).toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
  });
export const copy = async (text) => {
  await navigator.clipboard.writeText(text);
  toast("已复制");
};
export function modal(title, body, save, confirm = "保存", danger = false) {
  const d = $("dialog");
  if (d.open) d.close();
  d.innerHTML =
    '<form><div class="row"><h2>' +
    esc(title) +
    '</h2><b class="grow"></b><button type="button" class="icon" id="cancel">' +
    i("x") +
    '</button></div><div class="fields">' +
    body +
    '</div><div class="error" id="dialog-error"></div><footer><button type="button" id="back">取消</button><button class="' +
    (danger ? "danger" : "primary") +
    '">' +
    esc(confirm) +
    "</button></footer></form>";
  d.showModal();
  $("#cancel").onclick = $("#back").onclick = () => d.close();
  d.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    let b = e.submitter;
    if (b) b.disabled = true;
    try {
      await save();
      d.close();
    } catch (err) {
      $("#dialog-error").innerText = err.message;
    } finally {
      if (b) b.disabled = false;
    }
  };
  icons();
}
export const field = (label, html) =>
  '<label class="field">' + esc(label) + html + "</label>";
export const input = (id, v = "", hint = "", type = "text") =>
  '<input autocomplete="off" id="' +
  id +
  '" type="' +
  type +
  '" value="' +
  esc(v) +
  '" placeholder="' +
  esc(hint) +
  '">';
export const select = (id, obj, v) =>
  '<select id="' + id + '">' + options(obj, v) + "</select>";
