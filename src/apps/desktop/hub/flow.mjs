// Local projection of the published board. Never issue workflow commands.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { join } from "node:path";

const providers = new Set([
  "grok",
  "antigravity",
  "cursor",
  "qoder",
  "qoder-cn",
]);
const key = (value) => createHash("sha256").update(value).digest("hex");
const person = (value) =>
  !value ? "" : providers.has(value) ? value : "成员-" + key(value).slice(0, 8);
const clean = (value) =>
  typeof value === "string"
    ? value
        .slice(0, 2000)
        .replace(/\/Users\/[^/\s]+/g, "~")
        .replace(/\b[\w.+-]+@[\w.-]+\.[\w-]+\b/g, "[邮箱]")
        .replace(
          /(?:sk-|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{10,}/g,
          "[已隐藏]",
        )
    : "";
const actions = {
  create: "已派单",
  claim: "已签收",
  start: "已开工",
  fail: "执行失败",
  submit: "已交回",
  reject: "已退回",
  review: "审核通过",
  test: "测试通过",
  accept: "验收通过",
  hold: "已挂起",
  unhold: "解除挂起",
  clarify: "已补充退回原因",
  deferred: "延后开工",
  takeover: "已接管",
  native_ready: "原生回执",
  interrupted: "执行中断",
  verify: "验证",
  rendered: "实机结果",
  handoff: "转交",
};

function malformed(row, strings, counts) {
  return (
    strings.some((k) => row[k] != null && typeof row[k] !== "string") ||
    counts.some(
      (k) => row[k] != null && (!Number.isSafeInteger(row[k]) || row[k] < 0),
    )
  );
}

export function readFlow(home) {
  const missing = {
    connected: false,
    updated: 0,
    version: "",
    orders: [],
    leaders: [],
    queue: [],
    details: false,
  };
  if (!home) return missing;
  let board;
  try {
    board = JSON.parse(
      readFileSync(
        join(home, "Library/Caches/local.codex.AgentTalk/flow-board.json"),
        "utf8",
      ),
    );
    if (
      ![
        board?.reviews?.items,
        board?.active,
        board?.leaders,
        board?.queue,
      ].every(
        (rows) =>
          Array.isArray(rows) &&
          rows.every((r) => r && typeof r === "object" && !Array.isArray(r)),
      ) ||
      !Number.isFinite(board.updated) ||
      board.reviews.items.some(
        (r) => typeof r.project !== "string" || typeof r.status !== "string",
      ) ||
      board.reviews.items.some(
        (r) =>
          !Number.isSafeInteger(r.id) ||
          malformed(r, ["task"], ["retries", "latest"]),
      ) ||
      board.active.some((r) =>
        malformed(r, ["assignee", "owner", "stage", "next"], ["children"]),
      ) ||
      board.leaders.some((r) =>
        malformed(
          r,
          ["next", "status", "client"],
          ["active", "running", "pending"],
        ),
      ) ||
      malformed(board.management || {}, ["version"], []) ||
      board.queue.some(
        (r) =>
          r.file === "待派" &&
          (!Array.isArray(r.eligible) ||
            !r.eligible.every((x) => typeof x === "string") ||
            typeof r.project !== "string" ||
            !Number.isSafeInteger(r.id)),
      )
    )
      return missing;
  } catch {
    return missing;
  }
  const active = new Map(board.active.map((a) => [a.id, a]));
  const orders = board.reviews.items.map((i) => {
    const a = active.get(i.id);
    return {
      id: i.id,
      project: i.project,
      job: "#" + i.id,
      summary: i.task || "",
      stage:
        a?.stage ??
        (["直接通过", "返工通过", "已通过"].includes(i.status)
          ? "已完成"
          : i.status),
      owner: a?.assignee || a?.owner || "",
      next: a?.next || "",
      round: (i.retries ?? 0) + 1,
      children: a?.children ?? 0,
      follow: !!a?.follow_up,
      events: [],
      latest: i.latest,
    };
  });
  const result = {
    connected: Date.now() / 1000 - board.updated < 120,
    updated: board.updated,
    version: board.management?.version || "",
    orders,
    leaders: (board.leaders || []).filter((l) => providers.has(l.client)),
    queue: (board.queue || [])
      .filter((r) => r.file === "待派")
      .map((r) => ({ project: r.project, id: r.id, eligible: r.eligible })),
    details: false,
  };
  let db;
  try {
    db = new DatabaseSync(
      join(home, "Library/Application Support/AgentTalkFlow/work.sqlite"),
      { readOnly: true },
    );
    db.exec("PRAGMA query_only=ON; BEGIN");
    // Only read jobs already published by the redacting HUD. No prompts,
    // raw model replies, session IDs or local project paths go to the UI.
    const info =
      db.prepare(`SELECT e.job,e.project,o.state FROM events e JOIN orders o
      ON e.project=o.project AND e.job=o.job WHERE e.id=? AND e.action='create'`);
    const events = db.prepare(`SELECT id,at,actor,action,epoch,
      json_array_length(json_extract(detail,'$.receipt.children')) children,
      json_extract(detail,'$.kind') kind FROM events WHERE project=? AND job=? ORDER BY id`);
    for (const row of orders) {
      const rec = info.get(row.id);
      if (!rec || !row.project.endsWith("·" + key(rec.project).slice(0, 6)))
        continue;
      const s = JSON.parse(rec.state);
      Object.assign(row, {
        job: clean(rec.job),
        status: s.status,
        held: !!s.hold,
        client:
          s.spec?.native && providers.has(s.chain[0]) ? s.chain[0] : undefined,
        baseline:
          typeof s.spec?.baseline === "string" &&
          /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(s.spec.baseline)
            ? s.spec.baseline
            : undefined,
        inspects:
          typeof s.spec?.inspects === "string" &&
          /^H[A-F0-9]{32}D$/.test(s.spec.inspects)
            ? s.spec.inspects
            : undefined,
        inspectedRound: Number.isSafeInteger(s.spec?.inspected_round)
          ? s.spec.inspected_round
          : undefined,
        owner: providers.has(s.owner) ? s.owner : row.owner || person(s.owner),
        reviewer: person(s.reviewer),
        tester: person(s.tester),
        director: person(s.chain.at(-1)),
        round: s.round,
        scope: clean(s.scope),
        criteria: clean(s.criteria),
        description: clean(s.requirements),
        plan: clean(s.plan),
        impact: clean(s.impact),
        stage: s.hold
          ? "已挂起"
          : s.status === "accepted"
            ? "已完成"
            : s.status === "blocked"
              ? "已冻结"
              : row.stage,
      });
      row.events = events.all(rec.project, rec.job).flatMap((e) => {
        const action = Object.hasOwn(actions, e.action)
          ? actions[e.action]
          : e.kind === "prepare"
            ? "提前备单"
            : "";
        if (!action) return [];
        if (
          e.epoch === row.round &&
          e.children &&
          ["submit", "native_ready"].includes(e.action)
        )
          row.children = e.children;
        return [
          {
            action: action + " · #" + e.id,
            at: e.at,
            actor: e.kind === "prepare" ? "调度后台" : person(e.actor),
            round: e.epoch,
          },
        ];
      });
    }
    result.details = true;
    addHandoffs(db, orders);
  } catch {
    /* The redacted board still works without a local ledger. */
  } finally {
    db?.close();
  }
  return result;
}

// A retry batch can mention the same job. Restrict joins to the approved
// initial batch and the first execution; never bridge failures or projects.
function addHandoffs(db, orders) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='batches'",
      )
      .get()
  )
    return;
  const visible = new Map(orders.map((o) => [o.id, o]));
  const recent = new Map();
  const stmt = db.prepare(`SELECT b.rowid batch,c.id id,e.action,e.at,e.actor,
 json_extract(c.detail,'$.chain[0]') client
 FROM batches b, json_each(b.detail,'$.items') i
 JOIN events c ON c.project=b.project AND c.job=json_extract(i.value,'$.job') AND c.action='create'
 JOIN events e ON e.job=c.job AND e.project=c.project
 WHERE json_extract(b.detail,'$.approved')=1 AND json_type(b.detail,'$.supervisor') IS NULL
 AND NOT EXISTS (SELECT 1 FROM json_each(b.result,'$.unassigned') u WHERE u.value=c.job)
 AND e.epoch=1 AND e.action IN ('create','start','submit')
 AND json_extract(c.detail,'$.native')=1
 ORDER BY b.rowid,e.id`);
  for (const event of stmt.iterate()) {
    const order = visible.get(event.id);
    const client = event.client ?? order?.owner;
    if (!order || !providers.has(client)) continue;
    const key = event.batch + "-" + client;
    const prev = recent.get(key);
    const at = Date.parse(event.at);
    if (event.action === "submit" && event.actor === client)
      recent.set(key, { from: order.job, at });
    if (event.action === "create" && prev && at >= prev.at) {
      order.handoff = {
        client,
        from: prev.from,
        create: at - prev.at,
        start: null,
      };
      recent.delete(key);
    }
    if (event.action === "start" && event.actor === client && order.handoff) {
      const created = Date.parse(order.events[0]?.at);
      if (at >= created)
        order.handoff.start = order.handoff.create + at - created;
    }
  }
}
