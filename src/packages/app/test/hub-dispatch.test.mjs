import { test } from "node:test";
import assert from "node:assert/strict";
import { splitTitles } from "../src/hub/splitTitles.ts";
import { elapsedLabel } from "../src/hub/elapsedLabel.ts";
import { dueHint } from "../src/hub/dueHint.ts";
import { randomUUID } from "node:crypto";
import { combine } from "../src/hub/model.ts";

const project = { id: randomUUID(), flowKey: "示例·fff123" };
const id = randomUUID();
const job = "H" + id.replaceAll("-", "").toUpperCase();
const task = {
  id,
  projectId: project.id,
  status: "待开发",
  title: "内部标题",
  description: "内部说明",
  dispatch: {
    job,
    developer: "cursor",
    peer: "grok",
    language: "TS",
    brief: "独立的边界函数",
  },
};
test("逐行解析在回车、空行和重复标题下仍保留大小写与内部空格", () => {
  assert.deepEqual(splitTitles(" A  B \r\n\n A  B\r a  b \nA B"), [
    "A  B",
    "a  b",
    "A B",
  ]);
  assert.deepEqual(splitTitles(" \n\t\r"), []);
});
test("调度耗时区分无效值、毫秒和秒", () => {
  assert.deepEqual(
    [NaN, -1, Infinity, 0, 7.9, 999, 1000, 6111].map(elapsedLabel),
    [
      "未知",
      "未知",
      "未知",
      "0 毫秒",
      "7 毫秒",
      "999 毫秒",
      "1.000 秒",
      "6.111 秒",
    ],
  );
});
test("已完成和未设期限不提醒，跨年按自然日比较", () => {
  for (const [due, done, expect] of [
    ["", false, ""],
    ["2026-12-31", true, ""],
    ["2026-12-31", false, "已逾期"],
    ["2027-01-01", false, "今日截止"],
    ["2027-01-02", false, ""],
  ])
    assert.equal(dueHint(due, "2027-01-01", done), expect);
});
test("项目合并真实事件，拒绝混版、跨项目、假通过与重复计数", () => {
  const common = {
    status: "accepted",
    stage: "已完成",
    project: project.flowKey,
    baseline: "a".repeat(40),
    events: [],
  };
  const d = { ...common, job: job + "D", client: "cursor", round: 2, id: 7 };
  const r = {
    ...common,
    job: job + "R",
    client: "grok",
    inspectedRound: 2,
    inspects: d.job,
    id: 8,
  };
  const work = (orders, connected = true) =>
    combine({
      projects: [project],
      tasks: [task],
      events: [],
      members: [],
      flow: { connected, details: true, orders },
    });
  assert.equal(work([]).local[0].stage, "待主管审批");
  assert.equal(work([d]).local[0].stage, "待互审审批");
  assert.equal(work([d, r]).all.length, 1);
  assert.equal(work([d, r]).remote.length, 2);
  assert.equal(work([d, r]).local[0].stage, "已完成");
  for (const variant of [
    { client: "cursor" },
    { inspectedRound: 1 },
    { inspects: "错单" },
    { baseline: "错版" },
  ])
    assert.equal(work([d, { ...r, ...variant }]).local[0].stage, "派工待核对");
  assert.equal(work([d, r], false).local[0].stage, "派工待核对");
  assert.equal(
    work([d, { ...r, project: "其他" }]).local[0].stage,
    "待互审审批",
  );
  assert.notEqual(
    work([d, { ...r, status: "pending", stage: "退回" }]).local[0].stage,
    "已完成",
  );
});
