export type Project = {
  id: string;
  name: string;
  owner: string;
  goal: string;
  plan: string;
  scope: string;
  due: string;
  flowKey: string;
};
export type Member = { id: string; name: string; role: string };
export type Requirement = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  priority: string;
  criteria: string;
};
export type Task = Omit<Requirement, "criteria"> & {
  dispatch?: {
    developer: string;
    peer: string;
    language: string;
    brief: string;
    job: string;
    at: string;
  };
  requirementId: string;
  scope: string;
  owner: string;
  reviewer: string;
  tester: string;
  due: string;
  status: string;
  progress: number;
  round: number;
};
export type Entry = {
  action: string;
  at: string;
  actor: string;
  taskId?: string;
  projectId?: string;
  note?: string;
  round?: number;
};
export type Order = {
  id: number;
  job: string;
  status?: string;
  held?: boolean;
  client?: string;
  baseline?: string;
  inspects?: string;
  inspectedRound?: number;
  handoff?: {
    client?: string;
    from: string;
    create: number;
    start: number | null;
  };
  project: string;
  summary: string;
  stage: string;
  owner: string;
  reviewer?: string;
  tester?: string;
  director?: string;
  next: string;
  round: number;
  children: number;
  follow: boolean;
  scope?: string;
  description?: string;
  criteria?: string;
  plan?: string;
  impact?: string;
  events: Entry[];
};
export type Leader = {
  client: string;
  active: number;
  pending: number;
  running: number;
  next: string;
  status: string;
};
export type Snapshot = {
  canRequest?: boolean;
  revision: number;
  projects: Project[];
  members: Member[];
  requirements: Requirement[];
  tasks: Task[];
  events: Entry[];
  flow: {
    connected: boolean;
    details: boolean;
    version: string;
    updated: number;
    orders: Order[];
    leaders: Leader[];
    queue: { id: number; project: string; eligible: string[] }[];
  };
};
export type Work = {
  key: string;
  title: string;
  project: string;
  owner: string;
  stage: string;
  events: Entry[];
  delivery?: { dev?: Order; audit?: Order; conflict: boolean };
  task?: Task;
  order?: Order;
};
export const names: Record<string, string> = {
  grok: "Grok",
  cursor: "Cursor",
  antigravity: "Antigravity",
  qoder: "Qoder",
  "qoder-cn": "Qoder CN",
};
export const steps = [
  "待开发",
  "开发中",
  "待审核",
  "待测试",
  "待验收",
  "已完成",
];
export const display = (name: string) =>
  Object.hasOwn(names, name) ? names[name] : name;
export const date = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
export function group(stage: string) {
  if (stage === "已完成" || stage === "已通过") return "已完成";
  if (/受阻|冻结|中断|补明细|延后|挂起|失败|退回|待核对/.test(stage))
    return "受阻";
  if (/互审|审核|测试|验收|终验|复核/.test(stage)) return "审测中";
  if (/开发中|执行中/.test(stage)) return "进行中";
  return "待开始";
}
export function combine(s: Snapshot) {
  const person = (id: string) => s.members.find((m) => m.id === id)?.name || id;
  const paired = new Set<number>();
  const local: Work[] = s.tasks.map((t) => {
    const project = s.projects.find((p) => p.id === t.projectId);
    const w: Work = {
      key: t.id,
      title: t.title,
      project: project?.name || "",
      owner: person(t.owner),
      stage: t.status,
      events: s.events.filter((e) => e.taskId === t.id),
      task: t,
    };
    const a = t.dispatch;
    if (!a) return w;
    const lookup = (suffix: string) =>
      s.flow.orders.find(
        (o) => o.project === project?.flowKey && o.job === a.job + suffix,
      );
    const dev = lookup("D"),
      audit = lookup("R");
    const conflict = !!(
      (dev && (dev.client !== a.developer || !dev.baseline || dev.inspects)) ||
      (audit &&
        (!dev ||
          audit.client !== a.peer ||
          audit.baseline !== dev.baseline ||
          audit.inspects !== dev.job ||
          audit.inspectedRound !== dev.round))
    );
    w.delivery = { dev, audit, conflict };
    w.owner = display(a.developer);
    if (conflict || !s.flow.details || !s.flow.connected) {
      w.stage = "派工待核对";
      return w;
    }
    for (const order of [dev, audit]) {
      if (!order) continue;
      paired.add(order.id);
      w.events.push(
        ...order.events.map((e) => ({
          ...e,
          action: (order === dev ? "开发 · " : "互审 · ") + e.action,
        })),
      );
    }
    w.events.sort((a, b) => a.at.localeCompare(b.at));
    if (!dev) w.stage = "待主管审批";
    else if (
      dev.status === "accepted" &&
      audit?.status === "accepted" &&
      !dev.held &&
      !audit.held
    )
      w.stage = "已完成";
    else if (
      !audit &&
      !dev.held &&
      ["submitted", "reviewed", "tested", "accepted"].includes(dev.status || "")
    )
      w.stage = "待互审审批";
    else {
      const active =
        audit &&
        audit.status !== "accepted" &&
        !dev.held &&
        ["submitted", "reviewed", "tested", "accepted"].includes(
          dev.status || "",
        )
          ? audit
          : dev;
      w.stage = (active === audit ? "互审 · " : "开发 · ") + active.stage;
    }
    return w;
  });
  const remote: Work[] = s.flow.orders.map((o) => ({
    key: "flow-" + o.id,
    title: o.job,
    project: o.project.split("·")[0]!,
    owner: display(o.owner),
    stage: o.stage,
    events: o.events,
    order: o,
  }));
  const all = local
    .concat(remote.filter((w) => !paired.has(w.order!.id)))
    .sort((a, b) =>
      (b.events.at(-1)?.at || "").localeCompare(a.events.at(-1)?.at || ""),
    );
  return { all, local, remote, person };
}
