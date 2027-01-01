import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const stages = ["待开发", "开发中", "待审核", "待测试", "待验收", "已完成"];
const labels = new Map([
  ["project", "项目"],
  ["member", "成员"],
  ["requirement", "需求"],
  ["task", "工单"],
]);

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value, label, max = 8000, optional = false) {
  if (value === undefined && optional) return "";
  check(
    typeof value === "string" && !value.includes("\0"),
    label + "必须是文本",
  );
  const result = value.trim();
  check(optional || result.length > 0, "请填写" + label);
  check(result.length <= max, label + "最多 " + max + " 字符");
  return result;
}

function date(value) {
  const due = text(value, "截止日期", 10, true);
  if (!due) return "";
  const stamp = Date.parse(due);
  check(
    /^\d{4}-\d\d-\d\d$/.test(due) &&
      !due.startsWith("0000") &&
      Number.isFinite(stamp) &&
      new Date(stamp).toISOString().slice(0, 10) === due,
    "截止日期应是有效的 YYYY-MM-DD 日期",
  );
  return due;
}

function lookup(rows, id, label) {
  const row = rows.find((item) => item.id === id);
  check(row, label + "不存在");
  return row;
}

function edit(state, kind, data) {
  const label = labels.get(kind);
  check(label, "不支持的操作");
  const rows = state[kind + "s"];
  const previous = Object.hasOwn(data, "id")
    ? lookup(rows, data.id, label)
    : null;
  const id = previous?.id ?? randomUUID();
  if (previous) {
    const locked = state.tasks.some(
      (task) =>
        (task.status !== stages[0] || task.dispatch) &&
        ((kind === "project" && task.projectId === id) ||
          (kind === "member" &&
            [task.owner, task.reviewer, task.tester].includes(id)) ||
          (kind === "requirement" && task.requirementId === id) ||
          (kind === "task" && task.id === id)),
    );
    check(!locked, "已关联开工记录或派工申请，不能修改" + label);
  }

  if (kind === "member" || kind === "project") {
    const name = text(data.name, label + "名称", 160);
    const key = name.normalize("NFKC").toLowerCase();
    check(
      !rows.some(
        (item) =>
          item.id !== id && item.name.normalize("NFKC").toLowerCase() === key,
      ),
      label + "名称重复",
    );
    if (kind === "member")
      return { id, name, role: text(data.role, "角色", 160) };
    return {
      id,
      name,
      owner: text(data.owner, "项目负责人", 160),
      goal: text(data.goal, "项目目标"),
      plan: text(data.plan, "计划", 8000, true),
      scope: text(data.scope, "范围", 8000, true),
      due: date(data.due),
      flowKey: text(data.flowKey, "关联项目", 512, true),
    };
  }

  const projectId = lookup(state.projects, data.projectId, "项目").id;
  check(!previous || previous.projectId === projectId, "不允许跨项目移动");
  const { priority } = data;
  check(["P0", "P1", "P2", "P3"].includes(priority), "优先级应为 P0 至 P3");
  const common = {
    id,
    projectId,
    title: text(data.title, "标题", 160),
    description: text(data.description, "描述"),
    priority,
  };
  if (kind === "requirement")
    return { ...common, criteria: text(data.criteria, "验收标准") };
  check(!Object.hasOwn(data, "dispatch"), "派工申请只能通过专用操作提交");
  const requirement = lookup(state.requirements, data.requirementId, "需求");
  check(requirement.projectId === projectId, "不能关联其他项目的需求");
  const { owner, reviewer, tester } = data;
  for (const person of [owner, reviewer, tester])
    lookup(state.members, person, "成员");
  check(
    new Set([owner, reviewer, tester]).size === 3,
    "开发、审核、测试须由三位不同成员负责",
  );
  check(
    (data.status === undefined || data.status === stages[0]) &&
      (data.progress === undefined || data.progress === 0) &&
      (data.round === undefined || data.round === 1),
    "工单状态、进度与轮次只能通过流转更新",
  );
  return {
    ...common,
    requirementId: requirement.id,
    scope: text(data.scope, "工单范围"),
    owner,
    reviewer,
    tester,
    due: date(data.due),
    status: stages[0],
    progress: 0,
    round: 1,
  };
}

function assignmentNote(state, task) {
  // Snapshot names now; later edits to the directory must not rewrite history.
  const previous = state.tasks.find((row) => row.id === task.id);
  const roles = [
    ["owner", "执行人"],
    ["reviewer", "审核人"],
    ["tester", "测试人"],
  ];
  const describe = (row) =>
    roles
      .map(
        ([key, label]) =>
          label + "：" + lookup(state.members, row[key], "成员").name,
      )
      .join("，");
  if (!previous) return task.title + " · " + describe(task);
  if (roles.every(([key]) => task[key] === previous[key])) return task.title;
  return (
    task.title +
    " · 改派前 " +
    describe(previous) +
    " · 改派后 " +
    describe(task)
  );
}

const privatePatterns = [
  /(?:\/(?:Users|home|root|private|Volumes)\/|~\/|\$(?:HOME|\{HOME\})\/|%USERPROFILE%|\b[a-z]:\/|\/\/[^/\s]+\/Users\/|file:\/\/)/i,
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}|:\/\/[^/\s]+@/i,
  /(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AKIA|ASIA|AIza)[\w-]{8,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+\S+|\beyJ[\w-]+\.[\w-]+\.[\w-]+/i,
  /(?:password|passwd|secret|token|api[-_ ]?key|authorization|cookie|密钥|密码|口令|令牌)["']?\s*[:=]\s*\S/i,
];

function dispatch(state, data, now) {
  const fields = ["id", "developer", "peer", "language", "brief", "confirmed"];
  check(
    Object.keys(data).length === fields.length &&
      fields.every((k) => Object.hasOwn(data, k)),
    "派工申请字段无效",
  );
  check(data.confirmed === true, "请确认派工范围和脱敏内容");
  const task = lookup(state.tasks, data.id, "工单");
  check(!task.dispatch, "该工单已提交派工申请");
  check(task.status === stages[0], "仅待开发工单可以申请派工");
  const project = lookup(state.projects, task.projectId, "项目");
  check(
    typeof project.flowKey === "string" && project.flowKey.trim(),
    "请先关联后台项目",
  );
  const pad = (n) => String(n).padStart(2, "0");
  const today = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join("-");
  for (const row of [project, task])
    check(!row.due || date(row.due) >= today, "项目或工单已过截止日期");
  const { developer, peer, language } = data;
  const clients = ["cursor", "grok", "qoder-cn", "qoder"];
  check(
    clients.includes(developer) && clients.includes(peer),
    "开发或互审客户端无效",
  );
  check(developer !== peer, "开发与互审必须分属不同组");
  check(["TS", "PYTHON", "RUST", "SWIFT"].includes(language), "提案语言无效");
  const brief = text(data.brief, "脱敏说明", 3000);
  const scan = brief.normalize("NFKC").replaceAll("\\", "/");
  check(
    !privatePatterns.some((pattern) => pattern.test(scan)),
    "说明中疑似含私人路径、邮箱或凭据，请先脱敏",
  );
  const job = "H" + task.id.replaceAll("-", "").toUpperCase();
  return {
    item: {
      ...task,
      dispatch: {
        developer,
        peer,
        language,
        brief,
        job,
        at: now.toISOString(),
      },
    },
    action: "派工申请 · 待主管审批",
    note: [job, language, developer + " 开发", peer + " 互审"].join(" · "),
  };
}

function move(state, data) {
  const task = lookup(state.tasks, data.id, "工单");
  check(!task.dispatch, "已提交派工申请，不能手动流转");
  const current = stages.indexOf(task.status);
  const next = stages.indexOf(data.status);
  const returned = current >= 2 && current <= 4 && next === 1;
  check(
    current >= 0 &&
      next > 0 &&
      (next === current + 1 || (current === 1 && next === 1) || returned),
    "工单不能越级流转或重新打开",
  );
  const note = text(data.note, "操作说明与证据");
  const round = task.round + Number(returned);
  const status = round > 3 ? "已冻结" : data.status;
  let progress = 100;
  if (data.progress !== undefined) {
    check(
      Number.isInteger(data.progress) &&
        data.progress >= 0 &&
        data.progress <= 100,
      "进度应为 0 至 100 的整数",
    );
  }
  if (next === 1) {
    progress =
      data.progress === undefined
        ? returned
          ? 0
          : task.progress
        : data.progress;
    check(progress < 100, "开发中进度不能达到 100%");
  }
  return {
    item: { ...task, status, round, progress },
    note,
    action:
      (returned ? "退回 · " : "") +
      task.status +
      " → " +
      status +
      " · 第" +
      round +
      "轮 · " +
      progress +
      "%",
  };
}

export function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS hub_entities (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS hub_events (
      revision INTEGER PRIMARY KEY, payload TEXT NOT NULL
    );
  `);
  // One statement gives readers a coherent view of both entities and history.
  const read = db.prepare(`
    SELECT kind, rowid AS sequence, payload FROM hub_entities
    UNION ALL
    SELECT 'event', revision, payload FROM hub_events
    ORDER BY kind, sequence
  `);
  const save =
    db.prepare(`INSERT INTO hub_entities(id,kind,payload) VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`);
  const append = db.prepare(
    "INSERT INTO hub_events(revision,payload) VALUES (?,?)",
  );

  function snapshot() {
    const state = {
      revision: 0,
      projects: [],
      members: [],
      requirements: [],
      tasks: [],
      events: [],
    };
    for (const row of read.all()) {
      state[row.kind + "s"].push(JSON.parse(row.payload));
      if (row.kind === "event") state.revision = row.sequence;
    }
    return state;
  }

  function write(state, kind, data, revision) {
    const type = kind === "move" || kind === "dispatch" ? "task" : kind;
    const now = new Date();
    let item, action, note;
    if (kind === "dispatch") {
      ({ item, action, note } = dispatch(state, data, now));
    } else if (kind === "move") {
      ({ item, action, note } = move(state, data));
    } else {
      item = edit(state, kind, data);
      action = (data.id ? "修改" : "新建") + labels.get(kind);
      note =
        kind === "task"
          ? assignmentNote(state, item)
          : (item.name ?? item.title);
    }
    save.run(item.id, type, JSON.stringify(item));
    append.run(
      revision + 1,
      JSON.stringify({
        id: randomUUID(),
        projectId: type === "project" ? item.id : (item.projectId ?? ""),
        taskId: type === "task" ? item.id : "",
        at: now.toISOString(),
        action,
        note,
        actor: "本机记录",
      }),
    );
  }

  function mutate(command) {
    check(record(command) && record(command.data), "操作参数无效");
    const { kind, data, revision } = command;
    let started = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      started = true;
      const state = snapshot();
      check(revision === state.revision, "版本冲突，请刷新后重试");
      if (kind === "split") {
        const { titles, ...fields } = data;
        check(
          !["id", "title", "dispatch"].some((key) => Object.hasOwn(data, key)),
          "拆单不能指定 id、title 或派工申请",
        );
        check(
          Array.isArray(titles) && titles.length >= 1 && titles.length <= 20,
          "一次只能拆分 1 至 20 条工单",
        );
        const seen = new Set();
        for (const [index, value] of titles.entries()) {
          const title = text(value, "标题", 160);
          check(!seen.has(title), "工单标题重复");
          seen.add(title);
          write(state, "task", { ...fields, title }, revision + index);
        }
      } else {
        write(state, kind, data, revision);
      }
      const result = snapshot();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (started) {
        try {
          db.exec("ROLLBACK");
        } catch {
          /* SQLite may have rolled back on I/O failure. */
        }
      }
      if (error.code?.startsWith("ERR_SQLITE"))
        throw new Error("本机数据库写入失败，请检查权限或稍后重试", {
          cause: error,
        });
      throw error;
    }
  }
  return { snapshot, mutate, close: () => db.close() };
}
