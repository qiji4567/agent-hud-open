import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openStore } from "./store.mjs";

function fixture(
  t,
  { file = ":memory:", flowKey = "示例·abc123", due = "", deadline = "" } = {},
) {
  const db = openStore(file);
  t.after(() => db.close());
  const send = (kind, data) =>
    db.mutate({ kind, data, revision: db.snapshot().revision });
  const project = send("project", {
    name: "测试项目",
    goal: "回归",
    owner: "本地负责人",
    flowKey,
    due,
  }).projects[0];
  const projectId = project.id;
  const requirement = send("requirement", {
    projectId,
    title: "需求",
    description: "说明",
    criteria: "标准",
    priority: "P1",
  }).requirements[0];
  const [owner, reviewer, tester] = ["执行", "审核", "测试"].map(
    (role) => send("member", { role, name: "本地" + role }).members.at(-1).id,
  );
  const draft = {
    projectId,
    requirementId: requirement.id,
    title: "待开发任务",
    description: "内部说明",
    scope: "只读",
    owner,
    reviewer,
    tester,
    priority: "P1",
    due: deadline,
  };
  const task = send("task", draft).tasks[0];
  const request = {
    id: task.id,
    developer: "cursor",
    peer: "grok",
    language: "RUST",
    brief: "核对公开样例",
    confirmed: true,
  };
  const dispatch = (extra = {}) => send("dispatch", { ...request, ...extra });
  return { db, send, project, requirement, draft, task, request, dispatch };
}

test("派工仅登记待审批，保留本地职责、进度和原有历史", (t) => {
  const { db, task, dispatch, request } = fixture(t);
  const prior = db.snapshot();
  const next = dispatch({ brief: "  核对公开样例  " });
  const event = next.events.at(-1);
  const job = "H" + task.id.replaceAll("-", "").toUpperCase();
  assert.match(job, /^H[A-F0-9]{32}$/);
  assert.equal(next.revision, prior.revision + 1);
  assert.deepEqual(next.members, prior.members);
  assert.deepEqual(next.events.slice(0, -1), prior.events);
  const { confirmed, id, ...expected } = request;
  assert.deepEqual(next.tasks, [
    { ...task, dispatch: { ...expected, job, at: event.at } },
  ]);
  assert.equal(event.taskId, id);
  assert.equal(event.actor, "本机记录");
  assert.match(event.action, /待主管审批/);
  assert.doesNotMatch(event.note, /本地|公开样例|内部说明/);
  assert.equal(new Date(event.at).toISOString(), event.at);
});

test("仅派工对象及其引用锁定，其他待开发工单仍可操作", (t) => {
  const { db, task, dispatch, send, project, requirement, draft } = fixture(t);
  const next = dispatch();
  for (const [kind, item] of [
    ["project", project],
    ["requirement", requirement],
    ["task", task],
    ...next.members.map((m) => ["member", m]),
  ])
    assert.throws(() => send(kind, item), /不能修改/);
  assert.throws(
    () => send("move", { id: task.id, status: "开发中", note: "越权" }),
    /手动/,
  );
  assert.throws(() => dispatch(), /已提交/);
  assert.deepEqual(db.snapshot(), next);
  const other = send("task", { ...draft, title: "第二项" }).tasks[1];
  assert.throws(
    () => send("task", { ...other, dispatch: next.tasks[0].dispatch }),
    /专用/,
  );
  send("move", { id: other.id, status: "开发中", note: "开始" });
  assert.throws(() => dispatch({ id: other.id }), /仅待开发/);
});

test("拒绝未知组、同组、错误语言、未确认、越界字段和敏感说明", (t) => {
  const { db, dispatch } = fixture(t);
  const prior = db.snapshot();
  for (const input of [
    { developer: "grok" },
    { peer: "cursor" },
    { developer: "local" },
    { peer: "antigravity" },
    { language: "JS" },
    { confirmed: "true" },
    { confirmed: false },
    { job: "spoof" },
    { id: "missing" },
  ])
    assert.throws(() => dispatch(input));
  for (const brief of [
    "",
    "a".repeat(3001),
    "~/.ssh/test",
    "/Users/A/file",
    "/home/test/x",
    "C:\\Users\\Test",
    "$HOME/info",
    "private@example.invalid",
    "password=example",
    "Authorization: Bearer example",
    "sk-example00000000",
    "github_pat_example00000000",
    "-----BEGIN PRIVATE KEY-----",
  ])
    assert.throws(() => dispatch({ brief }));
  assert.deepEqual(db.snapshot(), prior);
  dispatch({
    developer: "qoder",
    peer: "qoder-cn",
    language: "PYTHON",
    brief: "a".repeat(3000),
  });
});

test("关联必填，项目与任务分别检查截止日，当天有效", (t) => {
  for (const opts of [
    { flowKey: "" },
    { due: "2001-01-01" },
    { deadline: "2001-01-01" },
  ])
    assert.throws(() => fixture(t, opts).dispatch(), /关联|截止/);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  fixture(t, { due: today, deadline: today }).dispatch({ language: "TS" });
  fixture(t).dispatch({
    language: "SWIFT",
    brief: "核对 https://example.invalid/sample",
  });
});

test("既有无派工字段记录重开可申请，并发旧修订不覆盖派工", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hub-assignment-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "test.sqlite");
  const { db, request } = fixture(t, { file });
  const second = openStore(file);
  t.after(() => second.close());
  const { revision, tasks } = second.snapshot();
  assert.equal(Object.hasOwn(tasks[0], "dispatch"), false);
  const issued = second.mutate({ revision, kind: "dispatch", data: request });
  assert.throws(
    () => db.mutate({ revision, kind: "dispatch", data: request }),
    /版本冲突/,
  );
  assert.deepEqual(db.snapshot(), issued);
  const reopened = openStore(file);
  t.after(() => reopened.close());
  assert.deepEqual(reopened.snapshot(), issued);
});
