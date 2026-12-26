// Display only fields used by the console. Legacy rows may lack attempts or usage.
const count = (value) =>
  Number.isSafeInteger(value) && value >= 0 ? value : 0;
const text = (value) => (typeof value === "string" ? value : "");
export const groupKey = (p, m) => JSON.stringify([p, m]);
export function normalizeRows(rows) {
  if (!Array.isArray(rows)) return [];
  const result = [];
  for (const row of rows) {
    if (
      typeof row?.time !== "string" ||
      !["成功", "失败", "已中止"].includes(row.status)
    )
      continue;
    const time = new Date(row.time);
    if (!Number.isFinite(time.getTime())) continue;
    const usage = row.usage;
    const prompt = count(usage?.prompt),
      completion = count(usage?.completion);
    const profile = text(row.profile),
      model = text(row.model);
    result.push({
      time,
      profile,
      model,
      group: groupKey(profile, model),
      status: row.status,
      kind: text(row.kind),
      failure: text(row.failure).slice(0, 40),
      seconds:
        Number.isFinite(row.seconds) && row.seconds >= 0 ? row.seconds : null,
      attempts:
        Number.isSafeInteger(row.attempts) && row.attempts >= 0
          ? row.attempts
          : null,
      prompt,
      completion,
      total: count(usage?.total) || prompt + completion,
      cached:
        Number.isSafeInteger(usage?.cached) &&
        usage.cached >= 0 &&
        usage.cached <= prompt
          ? usage.cached
          : null,
      reasoning:
        Number.isSafeInteger(usage?.reasoning) &&
        usage.reasoning >= 0 &&
        usage.reasoning <= completion
          ? usage.reasoning
          : null,
      first_text:
        Number.isFinite(row.first_text) && row.first_text >= 0
          ? row.first_text
          : null,
      estimated: usage?.estimated === true,
    });
  }
  return result.sort((a, b) => b.time - a.time);
}

export function aggregate(rows) {
  let prompt = 0,
    completion = 0,
    total = 0,
    estimated = false,
    stopped = 0,
    failed = 0,
    seconds = 0,
    timed = 0,
    retries = 0,
    untracked = 0;
  for (const row of rows) {
    prompt += row.prompt;
    completion += row.completion;
    total += row.total;
    estimated ||= row.estimated;
    if (row.status === "已中止") stopped++;
    else {
      if (row.status === "失败") failed++;
      if (row.seconds !== null) {
        seconds += row.seconds;
        timed++;
      }
    }
    if (row.attempts === null) untracked++;
    else retries += Math.max(0, row.attempts - 1);
  }
  const completed = rows.length - stopped,
    success = completed - failed;
  return {
    count: rows.length,
    success,
    failed,
    stopped,
    retries,
    untracked,
    prompt,
    completion,
    total,
    estimated,
    rate: completed ? Math.round((1000 * success) / completed) / 10 : null,
    seconds: timed ? seconds / timed : null,
  };
}
export function rangeRows(rows, range, now = new Date()) {
  if (!["1", "7", "30"].includes(range)) return rows;
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  end.setDate(end.getDate() + 1);
  start.setDate(start.getDate() + 1 - Number(range));
  return rows.filter((r) => r.time >= start && r.time < end);
}
const dayIndex = (d) =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
const monthIndex = (d) => d.getFullYear() * 12 + d.getMonth();
const pad = (n) => String(n).padStart(2, "0");
// Calendar buckets use local dates. UTC is only used to count days across DST.
export function trend(rows, range, now = new Date()) {
  if (!rows.length) return [];
  const newest = rows[0].time,
    oldest = rows.at(-1).time;
  const last =
    range === "all" && dayIndex(newest) > dayIndex(now) ? newest : now;
  let index, label, from, to;
  if (range === "1") {
    index = (d) => d.getHours();
    label = (v) => pad(v) + ":00";
    from = 0;
    to = 23;
  } else if (range === "all" && dayIndex(last) - dayIndex(oldest) >= 31) {
    const byYear = monthIndex(last) - monthIndex(oldest) >= 30;
    const step = byYear
      ? Math.max(
          1,
          Math.ceil((last.getFullYear() - oldest.getFullYear() + 1) / 25),
        )
      : 1;
    index = byYear ? (d) => Math.floor(d.getFullYear() / step) : monthIndex;
    label = byYear
      ? (v) => (step > 1 ? v * step + "–" + (v * step + step - 1) : String(v))
      : (v) => Math.floor(v / 12) + "/" + pad((v % 12) + 1);
    from = index(oldest);
    to = index(last);
  } else {
    index = dayIndex;
    label = (v) => {
      const d = new Date(v * 86400000);
      return pad(d.getUTCMonth() + 1) + "/" + pad(d.getUTCDate());
    };
    to = index(last);
    from =
      range === "all"
        ? Math.min(to - 6, index(oldest))
        : to - Number(range) + 1;
  }
  const slots = Array.from({ length: to - from + 1 }, (_, n) => ({
    label: label(from + n),
    rows: [],
  }));
  for (const row of rows) slots[index(row.time) - from]?.rows.push(row);
  return slots.map((s) => ({ label: s.label, ...aggregate(s.rows) }));
}
export function breakdown(rows) {
  const latency = rows
    .filter((row) => row.status === "成功" && Number.isFinite(row.first_text))
    .map((row) => row.first_text)
    .sort((a, b) => a - b);
  const sumField = (field) => {
    const values = rows.map((row) => row[field]).filter(Number.isFinite);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const percentile = (p) =>
    latency.length ? latency[Math.ceil(latency.length * p) - 1] : null;
  return {
    samples: latency.length,
    median:
      latency.length && latency.length % 2 === 0
        ? (latency[latency.length / 2 - 1] + latency[latency.length / 2]) / 2
        : percentile(0.5),
    slow: percentile(0.95),
    cached: sumField("cached"),
    reasoning: sumField("reasoning"),
  };
}
export function toReport(rows) {
  return rows.map(({ time, group, ...row }) => ({
    ...row,
    time: time.toISOString(),
  }));
}
