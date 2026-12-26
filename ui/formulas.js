// KaTeX renders both MathML and visual HTML for the same formula. A text
// selection should contain the original TeX once, including its delimiters.
export function latex(el) {
  const formula = el.dataset.formula.trim();
  return el.dataset.display === "1"
    ? "$$\n" + formula + "\n$$"
    : "$" + formula + "$";
}

function asText(fragment) {
  fragment.querySelectorAll("[data-formula]").forEach((el) => {
    const token = latex(el);
    el.replaceWith(
      document.createTextNode(
        el.dataset.display === "1" ? "\n" + token + "\n" : token,
      ),
    );
  });
  fragment.querySelectorAll(".codecopy,.mathCopy").forEach((el) => el.remove());
  fragment.querySelectorAll("br").forEach((el) => el.replaceWith("\n"));
  fragment.querySelectorAll("tr").forEach((tr) => {
    for (const cell of [...tr.children].slice(1)) cell.before("\t");
  });
  fragment
    .querySelectorAll("p,pre,li,h1,h2,h3,h4,h5,h6,tr,blockquote,ul,ol")
    .forEach((el) => el.after("\n"));
  return fragment.textContent;
}

export function headingText(heading) {
  if (!heading.querySelector("[data-formula]")) return heading.innerText;
  return asText(heading.cloneNode(true)).trim().replace(/\s+/g, " ");
}

const closest = (node, selector) =>
  (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest(
    selector,
  );
export function selectionText(article, onlyRich = false) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return "";
  const range = selection.getRangeAt(0).cloneRange();
  if (!article.contains(range.commonAncestorContainer)) return "";
  const from = closest(range.startContainer, "[data-formula]");
  const to = closest(range.endContainer, "[data-formula]");
  if (from) range.setStartBefore(from);
  if (to) range.setEndAfter(to);
  const base = range.commonAncestorContainer;
  const root = base.nodeType === Node.ELEMENT_NODE ? base : base.parentElement;
  const rich =
    from ||
    to ||
    [...root.querySelectorAll("[data-formula],.codecopy")].some((el) =>
      range.intersectsNode(el),
    );
  if (!rich) return onlyRich ? "" : selection.toString();
  return asText(range.cloneContents()).trim();
}

export function copyRichSelection(e) {
  if (
    e.defaultPrevented ||
    !e.clipboardData ||
    e.target.closest("textarea,input")
  )
    return;
  const anchor = window.getSelection()?.anchorNode;
  if (!anchor) return;
  const article = closest(anchor, "article");
  if (!article || article.classList.contains("plain")) return;
  const text = selectionText(article, true);
  if (!text) return;
  e.clipboardData.setData("text/plain", text);
  e.preventDefault();
}
