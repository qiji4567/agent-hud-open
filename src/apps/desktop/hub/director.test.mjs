import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { plan, approve } from "./director.mjs";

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
const input = {
  task,
  project,
  phase: "develop",
  director: randomUUID(),
  reviewer: randomUUID(),
  tester: randomUUID(),
  baseline: "a".repeat(40),
  today: "2030-01-01",
};
const dev = plan(input);
const author = {
  status: "submitted",
  round: 2,
  chain: ["cursor", input.director],
  spec: { ...dev.batch.items[0], native: true },
};
test("审批绑定脱敏内容与人员，预览和失配均不调用后台", () => {
  const calls = [];
  const send = (...args) => calls.push(args);
  assert.throws(() => approve(dev, "", send));
  assert.throws(() =>
    approve(plan({ ...input, tester: randomUUID() }), dev.digest, send),
  );
  assert.throws(() =>
    approve(plan({ ...input, today: "2030-01-02" }), dev.digest, send),
  );
  assert.equal(calls.length, 0);
  approve(dev, dev.digest, send);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ["batch", job + "DB"]);
  assert.doesNotMatch(calls[0][2], /内部/);
  assert.equal(dev.batch.items[0].requirements, task.dispatch.brief);
  for (const data of [
    { reviewer: input.tester },
    { phase: "retry" },
    { task: { ...task, due: "2020-01-01" } },
    { project: { ...project, due: "2020-01-01" } },
    { task: { ...task, dispatch: { ...task.dispatch, peer: "cursor" } } },
  ])
    assert.throws(() => plan({ ...input, ...data }));
});
test("互审须为同主管同版已交回的真实另一组，绑定具体轮次", () => {
  const review = (changes) =>
    plan({ ...input, phase: "review", author: { ...author, ...changes } });
  const audit = review({});
  assert.deepEqual(audit.batch.pool, ["grok"]);
  assert.equal(audit.batch.items[0].inspects, job + "D");
  assert.equal(audit.batch.items[0].inspected_round, 2);
  assert.notEqual(audit.digest, review({ round: 3 }).digest);
  for (const data of [
    { chain: ["grok", input.director] },
    { status: "pending" },
    { hold: {} },
    { spec: { ...author.spec, baseline: "b".repeat(40) } },
    { spec: { ...author.spec, requirements: "替换" } },
  ])
    assert.throws(() => review(data));
});
