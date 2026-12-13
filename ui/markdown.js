import { tr, english } from "./lang";
import { Marked } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import "katex/dist/katex.min.css";
import hljs from "highlight.js/lib/common";
import { button, esc, copy } from "./view";

function math(block) {
  const pattern = block
    ? /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n|$)/
    : /^(?:\\\((.+?)\\\)|\$\$(.+?)\$\$|\$(?!\s)((?:\\.|[^$\n])+?)\$(?!\d)|\\\[(.+?)\\\])/;
  return {
    name: block ? "blockMath" : "inlineMath",
    level: block ? "block" : "inline",
    start(src) {
      return src.search(block ? /(?:^|\n)(?:\$\$|\\\[)/ : /\\[\[(]|\$/);
    },
    tokenizer(src) {
      const match = pattern.exec(src);
      if (match)
        return {
          type: block ? "blockMath" : "inlineMath",
          raw: match[0],
          formula: match.slice(1).find(Boolean),
          display:
            block || match[0].startsWith("$$") || match[0].startsWith("\\["),
        };
    },
    renderer(tok) {
      return `<span data-formula="${esc(tok.formula)}" data-display="${+tok.display}"></span>`;
    },
  };
}
const md = new Marked({
  extensions: [math(true), math(false)],
  breaks: true,
  renderer: {
    html: ({ text }) => esc(text),
    image: ({ text }) => esc(text),
    code: ({ text, lang }) =>
      '<pre><code data-lang="' +
      esc(lang?.split(/\s/)[0]) +
      '">' +
      esc(text) +
      "</code></pre>",
  },
});
export function render(node, source, query = "") {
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
    ADD_ATTR: ["data-formula", "data-display", "data-lang"],
  });
  node.querySelectorAll("[data-formula]").forEach((el) => {
    katex.render(el.dataset.formula, el, {
      displayMode: el.dataset.display === "1",
      throwOnError: false,
      trust: false,
      strict: "ignore",
      maxSize: 20,
      maxExpand: 600,
    });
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
export function highlight(node, query) {
  if (query.trim()) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const targets = [];
    while (walker.nextNode())
      if (!walker.currentNode.parentElement.closest(".katex,button"))
        targets.push(walker.currentNode);
    const regex = new RegExp(
      "(" +
        query
          .trim()
          .split(/\s+/)
          .map((t) => t.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&"))
          .join("|") +
        ")",
      "gi",
    );
    for (const text of targets) {
      const parts = text.data.split(regex);
      if (parts.length > 1)
        text.replaceWith(
          ...parts.map((t, n) =>
            n % 2
              ? Object.assign(document.createElement("mark"), {
                  textContent: t,
                })
              : t,
          ),
        );
    }
  }
}
