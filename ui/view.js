import { tr } from "./lang";
import {
  createIcons,
  BookOpen,
  GitBranch,
  GraduationCap,
  CalendarDays,
  Undo2,
  Bold,
  Italic,
  Heading2,
  SquareCode,
  Sigma,
  Radical,
  Layers,
  Plus,
  Library,
  Pin,
  Star,
  Archive,
  Palette,
  Image,
  Languages,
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
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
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
  Network,
  Waypoints,
  PanelRight,
  Link2,
  Unlink2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  FilePlus2,
  FileText,
  Pencil,
  Minus,
  Maximize,
  Scan,
  Target,
  SlidersHorizontal,
  CircleHelp,
  ListFilter,
  Folder,
  Tags,
  Ellipsis,
  Check,
  FilePenLine,
  List,
  Focus,
  SearchX,
  Command,
  ArrowDown,
  ArrowDownToLine,
} from "lucide";
const symbols = {
  BookOpen,
  GitBranch,
  GraduationCap,
  CalendarDays,
  Undo2,
  Bold,
  Italic,
  Heading2,
  SquareCode,
  Sigma,
  Radical,
  Layers,
  Plus,
  Library,
  Pin,
  Star,
  Archive,
  Palette,
  Image,
  Languages,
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
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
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
  Network,
  Waypoints,
  PanelRight,
  Link2,
  Unlink2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  FilePlus2,
  FileText,
  Pencil,
  Minus,
  Maximize,
  Scan,
  Target,
  SlidersHorizontal,
  CircleHelp,
  ListFilter,
  Folder,
  Tags,
  Ellipsis,
  Check,
  FilePenLine,
  List,
  Focus,
  SearchX,
  Command,
  ArrowDown,
  ArrowDownToLine,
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
    '<button type="button" class="' +
    cls +
    '" data-act="' +
    action +
    '" data-val="' +
    esc(value) +
    '" title="' +
    esc(title || label) +
    '" aria-label="' +
    esc(label || title) +
    '">' +
    i(icon) +
    esc(label) +
    "</button>"
  );
}
export function options(obj, value, id) {
  return Object.entries(obj)
    .map(
      ([key, label]) =>
        '<option value="' +
        esc(key) +
        '" ' +
        (key === value ? "selected" : "") +
        ">" +
        esc(
          ["appearance", "provider", "model", "profile"].includes(id)
            ? tr(label)
            : label,
        ) +
        "</option>",
    )
    .join("");
}
export const identity = (arr) => Object.fromEntries(arr.map((v) => [v, v]));
let timer;
export function toast(text) {
  clearTimeout(timer);
  const t = $("#toast");
  t.innerText = tr(text);
  t.classList.add("show");
  timer = setTimeout(() => t.classList.remove("show"), 3500);
}
export const api = (name, ...args) => window.pywebview.api[name](...args);
export const num = (n) => Number(n || 0).toLocaleString("en-US");
export const date = (t) =>
  new Date(t * 1000).toLocaleDateString(document.documentElement.lang, {
    month: "short",
    day: "numeric",
  });
export const copy = async (text) => {
  await navigator.clipboard.writeText(text);
  toast(tr("已复制"));
};
export function modal(title, body, save, confirm = tr("保存"), danger = false) {
  const d = $("dialog");
  if (d.open) d.close();
  d.innerHTML =
    '<form><div class="row"><h2>' +
    esc(title) +
    '</h2><b class="grow"></b><button type="button" class="icon" id="cancel" aria-label="' +
    tr("取消") +
    '">' +
    i("x") +
    '</button></div><div class="fields">' +
    body +
    `</div><div class="error" id="dialog-error"></div><footer><button type="button" id="back">${tr("取消")}</button><button class="` +
    (danger ? "danger" : "primary") +
    '">' +
    esc(confirm) +
    "</button></footer></form>";
  d.showModal();
  d.onclose = () => {
    if (!d.open) d.replaceChildren();
  };
  $("#cancel").onclick = $("#back").onclick = () => d.close();
  const form = d.querySelector("form");
  const btn = form.querySelector("footer button:last-child");
  let saving = false;
  const cancel = (e) => {
    if (saving) e.preventDefault();
  };
  d.addEventListener("cancel", cancel);
  d.addEventListener("close", () => d.removeEventListener("cancel", cancel), {
    once: true,
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (saving || btn.disabled) return;
    saving = true;
    btn.disabled = true;
    form.inert = true;
    form.querySelector("#dialog-error").textContent = "";
    try {
      const result = await save();
      if (result !== false && form.isConnected) d.close();
    } catch (err) {
      form.querySelector("#dialog-error").innerText = tr(err.message);
    } finally {
      saving = false;
      form.inert = false;
      btn.disabled = false;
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
  '<select id="' + id + '">' + options(obj, v, id) + "</select>";
