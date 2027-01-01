import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./native.mjs", import.meta.url));
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "agent-hub-native-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return {
    home,
    call(method, params = {}, demo = false) {
      const result = spawnSync(
        process.execPath,
        [script, ...(demo ? ["--demo"] : [])],
        {
          env: { HOME: home, USERPROFILE: home },
          input: JSON.stringify({ method, params }),
          encoding: "utf8",
          timeout: 10000,
        },
      );
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    },
  };
}
const data = {
  name: "计划",
  owner: "负责人",
  goal: "目标",
  flowKey: "测试·abc123",
};
const create = { kind: "project", revision: 0, data };
test("原生入口只接收指定方法，拒绝数据源覆盖和超长请求", (t) => {
  const { home, call } = fixture(t);
  assert.match(call("flow.start").error, /不支持/);
  assert.match(call("hub.state", { file: "other" }).error, /不支持/);
  assert.match(call("hub.change", { ...create, demo: true }).error, /不支持/);
  assert.match(
    call("hub.change", { ...create, data: { goal: "字".repeat(100001) } })
      .error,
    /记录过长/,
  );
  assert.deepEqual(readdirSync(home), []);
});
test("规划库跨进程持久化，演示库隔离，拒绝旧版本和重复后台关联", (t) => {
  const { call } = fixture(t);
  const initial = call("hub.state").result;
  assert.equal(initial.revision, 0);
  assert.equal(initial.flow.connected, false);
  const saved = call("hub.change", create).result;
  assert.equal(saved.revision, 1);
  assert.equal("flow" in saved, false);
  assert.match(call("hub.change", create).error, /已关联/);
  assert.match(
    call("hub.change", {
      ...create,
      data: { ...data, name: "新计划", flowKey: "" },
    }).error,
    /版本冲突/,
  );
  assert.match(
    call("hub.change", {
      ...create,
      revision: 1,
      data: { ...data, name: "新计划", flowKey: " 测试·abc123 " },
    }).error,
    /已关联/,
  );
  assert.equal(call("hub.state", {}, true).result.projects.length, 0);
  const demo = call("hub.change", create, true).result;
  assert.notEqual(demo.projects[0].id, saved.projects[0].id);
  assert.deepEqual(call("hub.state", {}, true).result.projects, demo.projects);
  assert.deepEqual(call("hub.state").result.projects, saved.projects);
});
test("离线与演示库均拒绝派工", (t) => {
  const { call } = fixture(t);
  for (const demo of [false, true])
    assert.match(
      call("hub.change", { kind: "dispatch", data: {}, revision: 0 }, demo)
        .error,
      /正式桌面版/,
    );
});
