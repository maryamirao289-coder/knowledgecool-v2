// Scan complete lines once. A blank line usually closes a Markdown block,
// except inside fenced code or display math. The unfinished tail stays text.
// The final answer is always parsed as a single document from the original.
function closed(body, close) {
  // A period or continuation after a formula is prose. It must not stall
  // every subsequent paragraph until the request completes.
  return close === "$$" ? body.includes("$$") : body.includes("\\]");
}
export class BlockCursor {
  scanned = 0;
  start = 0;
  ready = 0;
  fence = "";
  equation = "";

  advance(text) {
    let end = text.indexOf("\n", this.scanned);
    while (end >= 0) {
      const line = text.slice(this.start, end).replace(/\r$/, "");
      this.start = end + 1;
      this.consume(line);
      end = text.indexOf("\n", this.start);
    }
    this.scanned = text.length;
    return this.ready;
  }

  consume(line) {
    const body = line.trim();
    if (this.fence) {
      if (
        body.startsWith(this.fence) &&
        [...body].every((ch) => ch === this.fence[0])
      ) {
        this.fence = "";
        this.ready = this.start;
      }
      return;
    }
    if (this.equation) {
      if (closed(body, this.equation)) {
        this.equation = "";
        this.ready = this.start;
      }
      return;
    }
    if (!body) {
      this.ready = this.start;
      return;
    }
    const fence = /^(`{3,}|~{3,})/.exec(body);
    if (fence) {
      this.fence = fence[1];
      return;
    }
    const close = body.startsWith("$$")
      ? "$$"
      : body.startsWith("\\[")
        ? "\\]"
        : "";
    if (close) {
      if (closed(body.slice(2), close)) this.ready = this.start;
      else this.equation = close;
    }
  }
}
