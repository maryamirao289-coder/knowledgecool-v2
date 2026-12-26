import test from "node:test";
import assert from "node:assert/strict";
import { BlockCursor } from "../ui/streamBlocks.js";

test("formats complete paragraphs across arbitrary chunks, not a lone newline", () => {
  const c = new BlockCursor();
  let text = "接线图💡\r\n\r";
  assert.equal(c.advance(text), 0);
  text += "\n频率 $f$";
  assert.equal(c.advance(text), "接线图💡\r\n\r\n".length);
  text += "\n\n第二节\n";
  assert.equal(c.advance(text), text.indexOf("第二节"));
});

test("code and math can span blank lines, backticks and CRLF boundaries", () => {
  for (const fragment of [
    "````cpp\nint n = 1;\n\n```\n\n````\n",
    "~~~ JS\r\n$$\r\n\r\nreturn 1;\r\n~~~\r\n",
    "$$\nT = t_1\n\n+ t_2\n$$\n",
    "\\[\n\\frac{1}{T}\n\n\\]\n",
    "$$a=b$$\n",
    "\\[a=b\\]\n",
  ]) {
    const c = new BlockCursor();
    const prefix = "## 时间\n\n";
    assert.equal(c.advance(prefix), prefix.length);
    for (let i = 1; i < fragment.length; i++) {
      assert.equal(c.advance(prefix + fragment.slice(0, i)), prefix.length);
    }
    assert.equal(
      c.advance(prefix + fragment + "后"),
      prefix.length + fragment.length,
    );
    assert.equal(
      c.advance(prefix + fragment + "后续\n\n"),
      prefix.length + fragment.length + 4,
    );
  }
});

test("does not interpret inline examples, prices or escaped brackets as displays", () => {
  for (const line of ["价格 $25", "``code``", "\\\\[", "时间 \\(T\\)"]) {
    const c = new BlockCursor();
    const value = line + "\n\n";
    assert.equal(c.advance(value), value.length);
  }
});

test("closing a formula with Chinese punctuation unblocks following paragraphs", () => {
  for (const src of [
    "$$\nT=1/f\n$$。\n",
    "\\[\nx=y\n\\]，所以\n",
    "$$a=b$$、$$c=d$$。\n",
  ]) {
    const cursor = new BlockCursor();
    const text = src + "\n下一个知识点。\n\n";
    assert.equal(cursor.advance(text), text.length);
  }
});
