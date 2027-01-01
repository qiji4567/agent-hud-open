import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFlow } from "./flow.mjs";

test("Only consecutive first attempts in the same approved batch share timing", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hub-timing-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const board = join(
    home,
    "Library/Caches/local.codex.AgentTalk/flow-board.json",
  );
  const ledger = join(
    home,
    "Library/Application Support/AgentTalkFlow/work.sqlite",
  );
  for (const file of [board, ledger])
    mkdirSync(dirname(file), { recursive: true });
  const project =
    "demo·" + createHash("sha256").update("p").digest("hex").slice(0, 6);
  const published = {
    updated: Date.now() / 1000,
    active: [],
    queue: [],
    leaders: [],
    reviews: {
      items: [1, 3, 5].map((id) => ({ id, project, status: "已通过" })),
    },
  };
  for (const broken of [
    { active: [null] },
    { active: [{ id: 1, assignee: {} }] },
    { active: [{ id: 1, stage: [] }] },
    { leaders: [{ client: "grok", next: {} }] },
    { queue: [{ file: "待派", id: 1, project, eligible: [{}] }] },
    { leaders: {} },
    { queue: "abc" },
  ]) {
    writeFileSync(board, JSON.stringify({ ...published, ...broken }));
    assert.equal(readFlow(home).connected, false);
  }
  writeFileSync(board, JSON.stringify(published));
  const db = new DatabaseSync(ledger);
  db.exec(
    "CREATE TABLE events(id,project,job,action,actor,epoch,at,detail);CREATE TABLE orders(project,job,state);CREATE TABLE batches(project,detail,result)",
  );
  for (const [id, job, action, ms] of [
    [1, "a", "create", 0],
    [2, "a", "submit", 10],
    [3, "b", "create", 16],
    [4, "b", "start", 130],
    [5, "c", "create", 140],
  ]) {
    db.prepare("INSERT INTO events VALUES(?,'p',?,?,?,1,?,?)").run(
      id,
      job,
      action,
      action === "create" ? "boss" : "grok",
      new Date(ms).toISOString(),
      JSON.stringify({ native: true }),
    );
    if (action === "create")
      db.prepare("INSERT INTO orders VALUES('p',?,?)").run(
        job,
        JSON.stringify({
          owner: "grok",
          chain: ["grok", "boss"],
          round: 1,
          status: "accepted",
        }),
      );
  }
  for (const jobs of [["a", "b"], ["c"]])
    db.prepare("INSERT INTO batches VALUES('p',?,?)").run(
      JSON.stringify({ approved: true, items: jobs.map((job) => ({ job })) }),
      "{}",
    );
  assert.deepEqual(
    readFlow(home).orders.map((o) => o.handoff),
    [
      undefined,
      { client: "grok", from: "a", create: 6, start: 120 },
      undefined,
    ],
  );
  db.exec(`UPDATE events SET detail=json_set(detail,'$.chain',json_array('grok','boss')) WHERE action='create';
  UPDATE orders SET state=json_set(state,'$.owner','boss','$.round',4) WHERE job='b'`);
  const setSpec = db.prepare(
    "UPDATE orders SET state=json_set(state,'$.spec',json(?)) WHERE job='b'",
  );
  setSpec.run(
    JSON.stringify({
      baseline: "/Users/fixture/secret/alpha",
      inspects: "/etc/secret",
      inspected_round: "private",
    }),
  );
  assert.doesNotMatch(JSON.stringify(readFlow(home)), /secret|private/);
  for (const n of [40, 64]) {
    const baseline = "b".repeat(n),
      inspects = "H" + "A".repeat(32) + "D";
    setSpec.run(JSON.stringify({ baseline, inspects, inspected_round: 2 }));
    const row = readFlow(home).orders[1];
    assert.equal(row.baseline, baseline);
    assert.equal(row.inspects, inspects);
    assert.equal(row.inspectedRound, 2);
  }
  const takeover = readFlow(home).orders[1];
  assert.notEqual(takeover.owner, "grok");
  assert.deepEqual(takeover.handoff, {
    client: "grok",
    from: "a",
    create: 6,
    start: 120,
  });
  db.exec(`UPDATE batches SET result='{"unassigned":["b"]}'`);
  assert.equal(readFlow(home).orders[1].handoff, undefined);
  db.close();
});

test("Cached acceptance stays complete without SQLite, unknown states stay unknown", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hub-fallback-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const board = join(
    home,
    "Library/Caches/local.codex.AgentTalk/flow-board.json",
  );
  mkdirSync(dirname(board), { recursive: true });
  const items = [
    "直接通过",
    "返工通过",
    "已通过",
    "需处理",
    "未知",
    "待验收",
  ].map((status, id) => ({ id, project: "demo", status, retries: 0 }));
  writeFileSync(
    board,
    JSON.stringify({
      reviews: { items },
      active: [{ id: 3, stage: "受阻·依赖" }],
      leaders: [],
      queue: [],
      updated: Date.now() / 1000,
    }),
  );
  const result = readFlow(home);
  assert.equal(result.details, false);
  assert.deepEqual(
    result.orders.map((o) => o.stage),
    ["已完成", "已完成", "已完成", "受阻·依赖", "未知", "待验收"],
  );
});
