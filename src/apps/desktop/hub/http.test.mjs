import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createHub } from "./server.mjs";

const project = {
  kind: "project",
  revision: 0,
  data: { name: "计划", owner: "负责人", goal: "临时夹具" },
};

async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "hub-http-"));
  const file = join(home, "local.sqlite");
  const board = join(
    home,
    "Library/Caches/local.codex.AgentTalk/flow-board.json",
  );
  const ledger = join(
    home,
    "Library/Application Support/AgentTalkFlow/work.sqlite",
  );
  mkdirSync(dirname(board), { recursive: true });
  mkdirSync(dirname(ledger), { recursive: true });
  const server = createHub({ file, home });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(home, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const get = (headers = {}) => fetch(origin + "/api/state", { headers });
  const post = (data, headers = {}) =>
    fetch(origin + "/api/change", {
      method: "POST",
      headers: {
        origin,
        "x-agent-hub": "1",
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(data),
    });
  async function read() {
    const response = await get();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  }
  return { board, ledger, get, post, read };
}

function publishBoard(board, updated = Date.now() / 1000) {
  const path = "/synthetic/example/.git";
  const project =
    "示例·" + createHash("sha256").update(path).digest("hex").slice(0, 6);
  const item = {
    id: 42,
    project,
    retries: 0,
    latest: 43,
    task: "已交回",
    status: "待审核",
  };
  writeFileSync(
    board,
    JSON.stringify({
      updated,
      management: { version: "test" },
      reviews: { items: [item] },
      active: [{ id: 42, stage: "待审核", assignee: "grok", children: 0 }],
      leaders: [{ client: "grok" }, { client: "unavailable" }],
      queue: [{ file: "待派", project, id: 55, eligible: ["grok"] }],
    }),
  );
  return path;
}

test("同源写入保护拒绝异源、错误请求类型和缺失标记", async (t) => {
  const { get, post, read } = await fixture(t);
  const before = await read();
  const origin = "https://example.invalid";
  const response = await get({ origin });
  assert.equal(response.status, 403);
  await response.text();
  for (const headers of [
    { origin },
    { origin: "" },
    { "content-type": "text/plain" },
    { "x-agent-hub": "" },
  ]) {
    const reply = await post(project, headers);
    assert.equal(reply.status, 403);
    await reply.text();
  }
  assert.deepEqual(await read(), before);
});

test("双窗口并发同版本仅一次写入有效，刷新后保留两次修改", async (t) => {
  const { post, read } = await fixture(t);
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a.revision, b.revision);
  const requests = [
    project,
    {
      ...project,
      revision: b.revision,
      data: { ...project.data, name: "另一计划" },
    },
  ];
  const responses = await Promise.all(requests.map((request) => post(request)));
  const winner = responses.findIndex((response) => response.status === 200);
  assert.ok(winner >= 0);
  const loser = 1 - winner;
  const saved = await responses[winner].json();
  assert.ok([400, 409].includes(responses[loser].status));
  assert.match((await responses[loser].json()).error, /版本冲突/);
  const latest = await read();
  assert.deepEqual(latest.projects, saved.projects);
  assert.equal(latest.projects[0].name, requests[winner].data.name);
  assert.equal(latest.events.length, 1);
  const retry = await post({ ...requests[loser], revision: latest.revision });
  assert.equal(retry.status, 200);
  const result = await retry.json();
  assert.equal(result.revision, 2);
  assert.deepEqual(
    result.projects.map((row) => row.name).sort(),
    requests.map((row) => row.data.name).sort(),
  );
  assert.deepEqual((await read()).events, result.events);
});

test("只读已发布调度记录，不暴露成员标识和原始回执，不改模拟调度库", async (t) => {
  const { board, ledger, read, post } = await fixture(t);
  const path = publishBoard(board);
  const db = new DatabaseSync(ledger);
  try {
    db.exec(`CREATE TABLE orders(project TEXT, job TEXT, state TEXT);
      CREATE TABLE events(id INTEGER,project TEXT,job TEXT,action TEXT,at TEXT,actor TEXT,epoch INTEGER,detail TEXT);`);
    const order = db.prepare("INSERT INTO orders VALUES(?,?,?)");
    const event = db.prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)");
    const record = {
      owner: "grok",
      reviewer: "private-review",
      tester: "private-test",
      chain: ["grok", "private-boss"],
      round: 1,
      requirements: "核验 demo@example.invalid",
      scope: "示例",
      status: "submitted",
    };
    order.run(path, "demo", JSON.stringify(record));
    order.run(path, "unpublished", JSON.stringify(record));
    const at = new Date().toISOString();
    event.run(42, path, "demo", "create", at, "private-boss", 1, "{}");
    event.run(
      43,
      path,
      "demo",
      "submit",
      at,
      "grok",
      1,
      JSON.stringify({ receipt: { children: [{ output: "private-reply" }] } }),
    );
    event.run(44, path, "unpublished", "create", at, "private-boss", 1, "{}");
  } finally {
    db.close();
  }
  const original = readFileSync(ledger);
  const cache = readFileSync(board);
  const { flow } = await read();
  assert.ok(flow.connected && flow.details);
  assert.equal(flow.orders.length, 1);
  assert.equal(flow.orders[0].job, "demo");
  assert.equal(flow.orders[0].children, 1);
  assert.equal(flow.orders[0].events.length, 2);
  assert.deepEqual(
    flow.leaders.map((row) => row.client),
    ["grok"],
  );
  assert.doesNotMatch(
    JSON.stringify(flow),
    /private-|unpublished|demo@example|synthetic/,
  );
  const saved = await post(project);
  assert.equal(saved.status, 200);
  await saved.json();
  assert.deepEqual(readFileSync(ledger), original);
  assert.deepEqual(readFileSync(board), cache);
});

for (const mode of ["缺失缓存", "缓存损坏", "过期看板", "明细不可用"]) {
  test(mode + "时仍可读写本地计划", async (t) => {
    const { board, read, post } = await fixture(t);
    if (mode === "缓存损坏") writeFileSync(board, "{");
    if (mode === "过期看板") publishBoard(board, 1);
    if (mode === "明细不可用") publishBoard(board);
    const state = await read();
    assert.equal(state.flow.connected, mode === "明细不可用");
    assert.equal(state.flow.details, false);
    assert.equal(
      state.flow.orders.length,
      ["过期看板", "明细不可用"].includes(mode) ? 1 : 0,
    );
    const response = await post(project);
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.deepEqual((await read()).projects, saved.projects);
  });
}
test("HTTP 预览不能写入派工请求", async (t) => {
  const { post } = await fixture(t);
  assert.equal(
    (await post({ kind: "dispatch", data: {}, revision: 0 })).status,
    403,
  );
});
