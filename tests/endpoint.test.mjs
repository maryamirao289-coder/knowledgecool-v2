import test from "node:test";
import assert from "node:assert/strict";
import { inspectAddress, readTimeout } from "../ui/endpoint.js";
test("safe local address preview does not send or include user secrets", () => {
  for (const value of [
    "https://host/path?key=fake",
    "https://user:fake@host",
    "ftp://host",
    "https://bad host",
    "https://host:0",
    "https://host\\@here",
  ]) {
    const check = inspectAddress(value, "chat");
    assert.ok(check.error);
    assert.doesNotMatch(JSON.stringify(check), /fake/);
  }
  assert.equal(
    inspectAddress("http://demo.example.org", "chat").warnings.length,
    2,
  );
  assert.deepEqual(
    inspectAddress("http://127.0.0.1:1337", "chat").warnings,
    [],
  );
  assert.equal(
    inspectAddress("https://api.example.org/v1/responses/", "chat", true).url,
    "https://api.example.org/v1/chat/completions",
  );
  assert.equal(
    inspectAddress(
      "https://api.example.org/v1/chat/completions",
      "responses",
      true,
    ).url,
    "https://api.example.org/v1/responses",
  );
});
test("blank overrides restore the profile defaults", () => {
  assert.equal(readTimeout(" "), null);
  assert.equal(readTimeout("300"), 300);
  for (const value of ["-1", "9", "1801", "12.5", "x", "2e2", "0x40"])
    assert.ok(Number.isNaN(readTimeout(value)));
});
