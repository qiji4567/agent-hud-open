import assert from "node:assert/strict";
import { test } from "node:test";
import { openStore } from "./store.mjs";

function setup(t) {
  const db = openStore(":memory:");
  t.after(() => db.close());
  const create = (kind, data) =>
    db
      .mutate({ kind, data, revision: db.snapshot().revision })
      [kind + "s"].at(-1);
  const projectId = create("project", {
    name: "拆单测试",
    owner: "主管",
    goal: "分工",
  }).id;
  const shared = { projectId, priority: "P2", description: "说明" };
  const requirementId = create("requirement", {
    ...shared,
    title: "需求",
    criteria: "标准",
  }).id;
  const [owner, reviewer, tester] = ["技术", "架构", "质量"].map(
    (role) => create("member", { name: role, role }).id,
  );
  const fields = {
    ...shared,
    requirementId,
    owner,
    reviewer,
    tester,
    scope: "存储",
  };
  create("task", { ...fields, title: "已有" });
  const revision = db.snapshot().revision;
  const split = (titles, extra = {}) =>
    db.mutate({
      kind: "split",
      revision,
      data: { ...fields, titles, ...extra },
    });
  return { db, fields, split, revision };
}

test("拆单按顺序继承需求和职责，逐条记录事件并拒绝重放", (t) => {
  const { db, fields, split, revision } = setup(t);
  const titles = Array.from({ length: 20 }, (_, i) => "工单 " + i);
  const state = split(titles.map((title) => " " + title + " "));
  assert.equal(state.revision, revision + 20);
  assert.equal(state.tasks[0].title, "已有");
  assert.equal(new Set(state.tasks.map((row) => row.id)).size, 21);
  assert.deepEqual(
    state.tasks.slice(1).map((row) => row.title),
    titles,
  );
  for (const [i, row] of state.tasks.slice(1).entries()) {
    assert.deepEqual(row, {
      ...fields,
      id: row.id,
      title: titles[i],
      due: "",
      status: "待开发",
      progress: 0,
      round: 1,
    });
    const event = state.events[revision + i];
    assert.equal(event.taskId, row.id);
    assert.equal(event.action, "新建工单");
    assert.match(event.note, /技术.*架构.*质量/);
  }
  assert.throws(() => split(["重放"]), /版本冲突/);
  assert.deepEqual(db.snapshot(), state);
});

test("后项失败回滚所有实体和事件，原版本可继续使用", (t) => {
  const { db, split, revision } = setup(t);
  const before = db.snapshot();
  for (const titles of [
    undefined,
    "单行",
    [],
    Array.from({ length: 21 }, (_, i) => String(i)),
    ["甲", " 甲 "],
    ["甲", " "],
    ["甲", null],
    ["甲", 1],
    ["甲", "长".repeat(161)],
    ["甲", "含\0空字符"],
  ]) {
    assert.throws(() => split(titles));
    assert.deepEqual(db.snapshot(), before);
  }
  assert.equal(split(["甲"]).revision, revision + 1);
});

test("拆单拒绝修改、代派和跳过单建校验", (t) => {
  const { db, split, fields } = setup(t);
  const before = db.snapshot();
  for (const extra of [
    { id: before.tasks[0].id },
    { title: "" },
    { dispatch: undefined },
    { status: "开发中" },
    { priority: "P4" },
    { owner: fields.tester },
    { requirementId: "不存在" },
    { scope: " " },
  ]) {
    assert.throws(() => split(["甲"], extra));
    assert.deepEqual(db.snapshot(), before);
  }
});
