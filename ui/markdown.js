import { tr } from "./lang";
import { latex, copyRichSelection } from "./formulas";
import "./formulas.css";
import { Marked } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import "katex/dist/katex.min.css";
import hljs from "highlight.js/lib/common";
import { button, esc, copy } from "./view";

document.addEventListener("copy", copyRichSelection);

// Consume the first unescaped matching delimiter. Looking ahead to the
// *last* delimiter on a line merges adjacent formulas and swallows prose.
function formulaToken(src, block) {
  const prefix = block
    ? /^ {0,3}(?:\$\$|\\\[)/.exec(src)?.[0]
    : /^(?:\\\(|\\\[|\$\$|\$)/.exec(src)?.[0];
  if (!prefix) return;
  const open = prefix.trimStart();
  let formula, end;
  if (open === "$") {
    const inline = /^\$(?![$\s])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src);
    if (!inline) return;
    end = inline[0].length;
    formula = inline[1];
  } else {
    const close = open === "\\[" ? "\\]" : open === "\\(" ? "\\)" : "$$";
    let pos = prefix.length;
    for (;;) {
      pos = src.indexOf(close, pos);
      if (pos < 0) return;
      let j = pos;
      while (j && src[j - 1] === "\\") j--;
      if ((pos - j) % 2 === 0) break;
      pos++;
    }
    formula = src.slice(prefix.length, pos);
    if (!formula.trim() || (!block && /\n[ \t]*\n/.test(formula))) return;
    end = pos + close.length;
  }
  if (block) {
    const tail = /^[ \t]*(?:\n|$)/.exec(src.slice(end));
    // Let the inline tokenizer retain any trailing punctuation or prose.
    if (!tail) return;
    end += tail[0].length;
  }
  return {
    type: block ? "blockMath" : "inlineMath",
    raw: src.slice(0, end),
    formula,
    display: open === "$$" || open === "\\[",
  };
}

function math(block) {
  return {
    name: block ? "blockMath" : "inlineMath",
    level: block ? "block" : "inline",
    start(src) {
      return src.search(block ? /(?:^|\n) {0,3}(?:\$\$|\\\[)/ : /\\[\[(]|\$/);
    },
    tokenizer(src) {
      return formulaToken(src, block);
    },
    renderer(tok) {
      return `<span data-formula="${esc(tok.formula)}" data-display="${+tok.display}"></span>`;
    },
  };
}
const wiki = {
  name: "wiki",
  level: "inline",
  start: (source) => source.indexOf("[["),
  tokenizer(source) {
    const m = /^\[\[([^\]\n|]{1,512})(?:\|([^\]\n]*))?\]\]/.exec(source);
    if (m)
      return { type: "wiki", raw: m[0], ref: m[1].trim(), text: m[2] || m[1] };
  },
  renderer(token) {
    return (
      '<span data-wiki="1" data-note="' +
      esc(token.ref) +
      '">' +
      esc(token.text) +
      "</span>"
    );
  },
};
const md = new Marked({
  extensions: [math(true), math(false), wiki],
  breaks: true,
  renderer: {
    html: ({ text }) => esc(text),
    image: ({ text }) => esc(text),
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      const value = href.trim();
      if (
        /^(?:[a-z][\w+.-]*:|\/\/|\\\\)/i.test(value) ||
        !/^(?:#.+|[^?#]*\.(?:md|txt)(?:#.*)?)$/i.test(value)
      )
        return text;
      return '<span data-note="' + esc(value) + '">' + text + "</span>";
    },
    code: ({ text, lang }) =>
      '<pre><code data-lang="' +
      esc(lang?.split(/\s/)[0]) +
      '">' +
      esc(text) +
      "</code></pre>",
  },
});
// Very large Markdown documents can create a DOM several orders of magnitude
// larger than the source. Offer the full plain text first, with opt-in preview.
export const largeDocument = (source) => source.length > 300000;

export function render(node, source, query = "", onReference = null) {
  try {
    return renderMarkdown(node, source, query, onReference);
  } catch {
    // A malformed formula or deeply nested Markdown must not break the reader.
    node.classList.add("plain");
    node.textContent = source;
    highlight(node, query);
    return [];
  }
}
function renderMarkdown(node, source, query, onReference) {
  node.classList.remove("plain");
  node.innerHTML = DOMPurify.sanitize(md.parse(source), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "form",
      "button",
      "img",
      "input",
      "video",
      "audio",
      "style",
      "textarea",
      "select",
      "source",
      "iframe",
      "object",
      "embed",
      "link",
      "meta",
    ],
    FORBID_ATTR: ["style", "id", "name", "src", "srcset", "href", "class"],
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: [
      "data-formula",
      "data-display",
      "data-lang",
      "data-note",
      "data-wiki",
    ],
  });
  if (onReference)
    node.querySelectorAll("[data-note]").forEach((el) => {
      el.className = "noteLink";
      el.tabIndex = 0;
      el.setAttribute("role", "link");
      el.title = el.dataset.note;
      el.onclick = () => onReference(el.dataset.note, el.dataset.wiki === "1");
      el.onkeydown = (e) => {
        if (e.key === "Enter" && !e.ctrlKey && !e.isComposing) {
          e.preventDefault();
          el.click();
        }
      };
    });
  node.querySelectorAll("[data-formula]").forEach((el) => {
    try {
      katex.render(el.dataset.formula, el, {
        displayMode: el.dataset.display === "1",
        throwOnError: false,
        trust: false,
        strict: "ignore",
        maxSize: 20,
        maxExpand: 600,
      });
    } catch {
      el.textContent = latex(el);
    }
    if (el.dataset.display === "1") {
      el.insertAdjacentHTML(
        "beforeend",
        button(
          "copyFormula",
          "copy",
          "",
          "icon mathCopy",
          tr("复制 LaTeX 公式"),
        ),
      );
      el.lastElementChild.onclick = () => copy(latex(el));
    }
  });
  node.querySelectorAll("pre code").forEach((el) => {
    const code = el.textContent;
    const language = el.dataset.lang;
    if (language && hljs.getLanguage(language) && code.length < 100000)
      el.innerHTML = hljs.highlight(code, { language }).value;
    else if (code.length < 12000)
      el.innerHTML = hljs.highlightAuto(code, [
        "python",
        "javascript",
        "cpp",
        "java",
        "bash",
        "json",
        "css",
        "sql",
        "xml",
        "c",
      ]).value;
    el.parentElement.insertAdjacentHTML(
      "afterbegin",
      button("copyCode", "copy", tr("复制"), "codecopy"),
    );
    el.parentElement.firstChild.onclick = () => copy(code);
  });
  const headings = [...node.querySelectorAll("h1,h2,h3,h4,h5,h6")];
  headings.forEach((el, n) => (el.id = "section-" + n));
  highlight(node, query);
  return headings;
}
export function clearHighlight(node) {
  const parents = new Set();
  for (const mark of node.querySelectorAll("mark[data-hit]")) {
    parents.add(mark.parentElement);
    mark.replaceWith(document.createTextNode(mark.textContent));
  }
  for (const el of parents) el.normalize();
  delete node.dataset.moreHits;
}

export function highlight(node, query) {
  if (!query.trim()) return;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const targets = [];
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!text.parentElement.closest(".katex,.codecopy,.mathCopy,mark"))
      targets.push(text);
  }
  const terms = [...new Set(query.trim().split(/\s+/))].sort(
    (a, b) => b.length - a.length,
  );
  const regex = new RegExp(
    terms.map((t) => t.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&")).join("|"),
    "gi",
  );
  let count = 0;
  for (const text of targets) {
    const fragment = document.createDocumentFragment();
    let start = 0;
    for (const hit of text.data.matchAll(regex)) {
      if (count === 2500) {
        node.dataset.moreHits = "1";
        break;
      }
      if (hit.index > start) fragment.append(text.data.slice(start, hit.index));
      const mark = document.createElement("mark");
      mark.dataset.hit = "";
      mark.textContent = hit[0];
      fragment.append(mark);
      start = hit.index + hit[0].length;
      count++;
    }
    if (start) {
      if (start < text.length) fragment.append(text.data.slice(start));
      text.replaceWith(fragment);
    }
    if (node.dataset.moreHits) break;
  }
}
