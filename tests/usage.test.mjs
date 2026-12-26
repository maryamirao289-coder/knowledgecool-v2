import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregate,
  breakdown,
  normalizeRows,
  rangeRows,
  toReport,
  trend,
} from "../ui/usage.js";
const now = new Date(2026, 3, 1, 22);
const nowRow = {
  time: now.toISOString(),
  status: "成功",
  seconds: 3,
  usage: { prompt: 20, completion: 3, total: 23 },
  attempts: 2,
};
const rows = normalizeRows([
  nowRow,
  { ...nowRow, status: "失败", usage: null, attempts: 3, seconds: 1 },
  { ...nowRow, status: "已中止", attempts: 0, seconds: 100, usage: {} },
  {
    time: "2026-03-26T00:00:00",
    status: "成功",
    usage: { total: 104, estimated: true },
  },
  { time: "2026-03-25T23:59:59", status: "成功", usage: [] },
  { time: "2024-01-20T00:30:00", status: "成功", usage: { total: "oops" } },
  null,
  {},
  5,
  { time: "invalid", status: "成功" },
  { time: "2026-03-01T10:00:00", status: "other" },
]);

test("success rate and mean time exclude intentional stops", () => {
  assert.equal(rows.length, 6);
  const day = rangeRows(rows, "1", now);
  assert.deepEqual(aggregate(day), {
    prompt: 20,
    completion: 3,
    total: 23,
    estimated: false,
    count: 3,
    success: 1,
    stopped: 1,
    failed: 1,
    retries: 3,
    untracked: 0,
    rate: 50,
    seconds: 2,
  });
  assert.equal(aggregate([day[2]]).rate, null);
  assert.equal(aggregate([]).seconds, null);
});

test("calendar filters handle month boundaries and incomplete legacy records", () => {
  const week = rangeRows(rows, "7", now);
  const stats = aggregate(week);
  assert.equal(stats.count, 4);
  assert.equal(stats.untracked, 1);
  assert.equal(stats.estimated, true);
  assert.equal(stats.total, 127);
  assert.equal(trend(week, "7", now)[0].label, "03/26");
  assert.equal(trend(week, "7", now)[6].total, 23);
  assert.equal(trend(rangeRows(rows, "1", now), "1", now).length, 24);
  assert.equal(trend(rangeRows(rows, "30", now), "30", now).length, 30);
  assert.equal(
    trend(rows, "all", now).reduce((n, s) => n + s.total, 0),
    127,
  );
  assert.equal(trend(rows, "all", now).length, 28);
  assert.deepEqual(trend([], "all", now), []);
});

test("unusually long histories are bounded and every row remains included", () => {
  const series = trend(
    normalizeRows([{ ...nowRow, time: "1200-01-01T12:00:00" }, nowRow]),
    "all",
    now,
  );
  assert(series.length < 30);
  assert.equal(
    series.reduce((n, s) => n + s.count, 0),
    2,
  );
});
test("provider metadata keeps zero, unavailable, and canceled cases distinct", () => {
  assert.deepEqual(breakdown(rows), {
    samples: 0,
    median: null,
    slow: null,
    cached: null,
    reasoning: null,
  });
  const samples = normalizeRows([
    {
      ...nowRow,
      first_text: 2,
      usage: { prompt: 6, cached: 0, completion: 6, reasoning: 4 },
    },
    {
      ...nowRow,
      first_text: 4,
      usage: { prompt: 4, cached: 90, completion: 1, reasoning: 2 },
    },
    {
      ...nowRow,
      first_text: 20,
      status: "已中止",
      usage: { prompt: 6, cached: 0 },
    },
    {
      ...nowRow,
      first_text: 90,
      status: "失败",
      prompt: "private prompt",
      api_key: "hidden",
    },
  ]);
  assert.deepEqual(breakdown(samples), {
    samples: 2,
    median: 3,
    slow: 4,
    cached: 0,
    reasoning: 4,
  });
  assert.doesNotMatch(
    JSON.stringify(toReport(samples)),
    /private|hidden|group/,
  );
  assert.equal(toReport(samples)[0].time, now.toISOString());
});
