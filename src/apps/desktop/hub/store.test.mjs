import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openStore } from "./store.mjs";

const project = {
  name: "独立项目",
  owner: "甲",
  goal: "验证本地计划",
  due: "2028-02-29",
};

function fixture(t, file = ":memory:") {
  const store = openStore(file);
  if (file === ":memory:") t.after(() => store.close());
  const send = (kind, data) =>
    store.mutate({ kind, data, revision: store.snapshot().revision });
  const { id: projectId } = send("project", project).projects[0];
  const requirement = send("requirement", {
    projectId,
    title: "需求",
    description: "说明",
    criteria: "标准",
    priority: "P1",
  }).requirements[0];
  const [owner, reviewer, tester] = ["开发", "审核", "测试"].map(
    (role) => send("member", { name: role, role }).members.at(-1).id,
  );
  const task = send("task", {
    projectId,
    requirementId: requirement.id,
    title: "工单",
    description: "任务",
    scope: "范围",
    owner,
    reviewer,
    tester,
    priority: "P2",
  }).tasks[0];
  const move = (status, progress, note = "验证证据") =>
    send("move", { id: task.id, status, progress, note }).tasks[0];
  return { store, send, task, move, requirement };
}

test("逐级开发、审核、测试与验收，保留本机证据", (t) => {
  const { store, task, move, send } = fixture(t);
  assert.equal(task.status, "待开发");
  assert.equal(send("task", { ...task, title: "修订" }).tasks[0].title, "修订");
  assert.equal(move("开发中", 0).progress, 0);
  assert.equal(move("开发中", 99).round, 1);
  for (const stage of ["待审核", "待测试", "待验收", "已完成"]) {
    const updated = move(stage);
    assert.equal(updated.status, stage);
    assert.equal(updated.progress, 100);
  }
  const state = store.snapshot();
  assert.equal(state.revision, state.events.length);
  assert.equal(state.events.at(-1).taskId, task.id);
  assert.equal(state.events.at(-1).projectId, task.projectId);
  assert.equal(state.events.at(-1).note, "验证证据");
  assert.ok(
    state.events.every(
      (e) => e.actor === "本机记录" && Number.isFinite(Date.parse(e.at)),
    ),
  );
  assert.throws(() => move("开发中"), /越级/);
  assert.throws(
    () => send("project", { ...state.projects[0], goal: "修改" }),
    /开工/,
  );
  assert.deepEqual(store.snapshot(), state);
});

test("退回逐轮累加，第三次退回冻结并阻止重启", (t) => {
  const { move } = fixture(t);
  move("开发中", 25);
  for (let i = 0; i < 3; i++) {
    move("待审核");
    if (i > 0) move("待测试");
    if (i > 1) move("待验收");
    const task = move("开发中");
    assert.equal(task.status, i === 2 ? "已冻结" : "开发中");
    assert.equal(task.round, i + 2);
    assert.equal(task.progress, 0);
  }
  assert.throws(() => move("开发中"), /越级/);
  assert.throws(() => move("已完成"), /越级/);
});

test("拒绝越级、越界、缺少证据和开工后的关联修改", (t) => {
  const { store, send, task, move, requirement } = fixture(t);
  const before = store.snapshot();
  assert.throws(() => move("已完成"), /越级/);
  assert.throws(() => move("开发中", 20, " "), /证据/);
  for (const value of [-1, 100, 101, 3.2, "50", null])
    assert.throws(() => move("开发中", value), /进度/);
  assert.deepEqual(store.snapshot(), before);
  move("开发中", 20);
  assert.throws(() => send("task", { ...task, title: "修改" }), /开工/);
  assert.throws(
    () => send("member", { ...before.members[1], name: "修改" }),
    /开工/,
  );
  assert.throws(
    () => send("requirement", { ...requirement, criteria: "修改" }),
    /开工/,
  );
  assert.throws(
    () => send("project", { ...before.projects[0], name: "修改" }),
    /开工/,
  );
});

test("项目引用与审测人选独立，非法编辑不破坏数据", (t) => {
  const { store, task, send, requirement } = fixture(t);
  const second = send("project", { ...project, name: "另一项目" }).projects[1];
  const state = store.snapshot();
  assert.throws(
    () => send("requirement", { ...requirement, projectId: second.id }),
    /跨项目/,
  );
  const { id, ...draft } = task;
  assert.throws(
    () => send("task", { ...draft, projectId: second.id }),
    /其他项目/,
  );
  assert.throws(
    () => send("task", { ...task, projectId: second.id }),
    /跨项目/,
  );
  assert.throws(() => send("task", { ...draft, owner: "缺失" }), /不存在/);
  for (const roles of [
    { owner: task.tester },
    { reviewer: task.owner },
    { tester: task.reviewer },
  ])
    assert.throws(() => send("task", { ...draft, ...roles }), /不同成员/);
  assert.throws(() => send("member", { name: " 开发 ", role: "测试" }), /重复/);
  assert.throws(() => send("task", { ...task, due: "2027-02-29" }), /日期/);
  assert.throws(() => send("task", { ...task, priority: "P9" }), /优先级/);
  assert.throws(() => send("task", { ...draft, status: "已完成" }), /流转/);
  assert.deepEqual(store.snapshot(), state);
});

test("独立连接的旧版本冲突不丢更新，关闭重开保留全部记录", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "store-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "store.sqlite");
  const first = openStore(file),
    second = openStore(file);
  let saved;
  try {
    const stale = second.snapshot().revision;
    first.mutate({ kind: "project", revision: stale, data: project });
    const next = {
      kind: "member",
      revision: stale,
      data: { name: "乙", role: "开发" },
    };
    assert.throws(() => second.mutate(next), /版本冲突/);
    saved = second.mutate({ ...next, revision: second.snapshot().revision });
    assert.deepEqual(first.snapshot(), saved);
    assert.equal(saved.revision, 2);
  } finally {
    first.close();
    second.close();
  }
  const reopened = openStore(file);
  try {
    assert.deepEqual(reopened.snapshot(), saved);
  } finally {
    reopened.close();
  }
});

test("待开发期间可改关联资料，工单引用不变", (t) => {
  const { store, send, task, requirement } = fixture(t);
  const before = store.snapshot();
  send("project", {
    ...before.projects[0],
    goal: "修订目标",
    flowKey: "项目关联",
  });
  send("requirement", { ...requirement, criteria: "修订标准" });
  send("member", { ...before.members[0], name: "新名称" });
  const after = store.snapshot();
  assert.deepEqual(after.tasks[0], task);
  assert.equal(after.members[0].name, "新名称");
  assert.equal(after.projects[0].flowKey, "项目关联");
  assert.equal(after.requirements[0].criteria, "修订标准");
  assert.equal(after.revision, before.revision + 3);
});

test("证据写入失败时同步回滚实体和版本", () => {
  const dir = mkdtempSync(join(tmpdir(), "store-rollback-"));
  const file = join(dir, "store.sqlite");
  const store = openStore(file);
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "CREATE TRIGGER fail_event BEFORE INSERT ON hub_events BEGIN SELECT RAISE(ABORT, 'test'); END;",
    );
    const before = store.snapshot();
    const command = { kind: "project", revision: 0, data: project };
    assert.throws(() => store.mutate(command), /数据库/);
    assert.deepEqual(store.snapshot(), before);
    db.exec("DROP TRIGGER fail_event");
    assert.equal(store.mutate(command).revision, 1);
  } finally {
    db.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("创建与改派三角色保留当时姓名，普通编辑不记改派", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "assignment-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "test.sqlite");
  const { store, send, task, move } = fixture(t, file);
  let saved;
  try {
    const fourth = send("member", { name: "丁", role: "开发" }).members.at(-1);
    const reassigned = { ...task, owner: fourth.id };
    const db = new DatabaseSync(file);
    try {
      const before = store.snapshot();
      db.exec(
        "CREATE TRIGGER fail_event BEFORE INSERT ON hub_events BEGIN SELECT RAISE(ABORT, 'test'); END;",
      );
      assert.throws(() => send("task", reassigned), /数据库/);
      assert.deepEqual(store.snapshot(), before);
      db.exec("DROP TRIGGER fail_event");
    } finally {
      db.close();
    }
    send("task", reassigned);
    send("task", { ...reassigned, title: "修订标题" });
    send("member", { ...fourth, name: "丁改名" });
    move("开发中", 1);
    assert.throws(() => send("task", task), /开工/);
    saved = store.snapshot();
    const [created, changed, edited] = saved.events.filter(
      (e) => e.taskId === task.id,
    );
    assert.match(created.note, /执行人：开发，审核人：审核，测试人：测试/);
    assert.match(
      changed.note,
      /改派前 执行人：开发，审核人：审核，测试人：测试.*改派后 执行人：丁，审核人：审核，测试人：测试/,
    );
    assert.doesNotMatch(changed.note, /改名/);
    assert.equal(edited.note, "修订标题");
    assert.equal(changed.actor, "本机记录");
  } finally {
    store.close();
  }
  const reopened = openStore(file);
  try {
    assert.deepEqual(reopened.snapshot(), saved);
  } finally {
    reopened.close();
  }
});
