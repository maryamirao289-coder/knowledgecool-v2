// Offline hints only. Never probe a pasted URL or silently append a version.
export function inspectAddress(address, format, vision = false) {
  const base = address.trim().replace(/\/+$/, "");
  const invalid = "请输入有效的 HTTP(S) API 地址，不含密钥或查询参数";
  let parsed;
  try {
    parsed = new URL(base);
  } catch {
    return { error: invalid };
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    !/^https?:\/\/[^/]/i.test(base) ||
    parsed.username ||
    parsed.password ||
    parsed.port === "0" ||
    /[?#\\\s\x00-\x1f]/.test(base) ||
    /^[a-z]+:\/\/[^/]*@/i.test(base)
  )
    return { error: invalid };
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  const warnings = [];
  if (parsed.protocol === "http:" && !local)
    warnings.push("此远程接口使用 HTTP，密钥和问答将以明文传输。");
  if (parsed.pathname === "/" && !local)
    warnings.push("当前仅填写了域名。请核对服务商是否要求 /v1 等路径。");
  if (/\/(?:models|images\/generations|embeddings)$/i.test(base))
    warnings.push("当前地址疑似其他接口，请填写问答基础地址或完整问答端点。");
  const root = base.replace(/\/(chat\/completions|responses)$/, "");
  const responses = format === "responses";
  return {
    url: root + (responses ? "/responses" : "/chat/completions"),
    vision: vision && !responses ? root + "/responses" : "",
    warnings,
  };
}
export function readTimeout(raw) {
  if (!raw.trim()) return null;
  if (!/^[0-9]+$/.test(raw.trim())) return NaN;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 10 && n <= 1800 ? n : NaN;
}
