import { Overview } from "./Overview";
import { Planning } from "./Planning";
import { Board } from "./Board";
import { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  CheckCheck,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FileText,
  FolderKanban,
  Layers3,
  LayoutDashboard,
  Menu,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Users,
  Waypoints,
  Workflow,
} from "lucide-react";
import { Load } from "./Load";
import { Rows } from "./Common";
import { Drawer, type EditorState } from "./Editor";
import {
  combine,
  date,
  display,
  group,
  type Snapshot,
  type Work,
} from "./model";

const tabs = [
  "工作台",
  "项目",
  "需求",
  "工单",
  "人员分配",
  "测试验收",
  "智能体调度",
];
const icons = [
  LayoutDashboard,
  FolderKanban,
  FileText,
  ClipboardList,
  Users,
  ClipboardCheck,
  Workflow,
];
const filters = ["全部", "待开始", "进行中", "审测中", "受阻", "已完成"];
import { summaries, stageColor } from "./labels";
import { webRequest, type HubRequest } from "./transport";
export default function Hub({
  request = webRequest,
}: {
  request?: HubRequest;
}) {
  const shell = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Snapshot>();
  const [issue, setIssue] = useState("");
  const [tab, setTab] = useState(0);
  const [model, setModel] = useState<EditorState>();
  const [selected, setSelected] = useState("");
  const [filter, setFilter] = useState("全部");
  const [mode, setMode] = useState("全部来源");
  const [search, setSearch] = useState("");
  const [board, setBoard] = useState(false);
  const [more, setMore] = useState(30);
  const [nav, setNav] = useState(false);
  const [notice, setNotice] = useState("");
  const [spinning, setSpinning] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const ref = useRef(0);
  async function refresh() {
    const id = ++ref.current;
    try {
      const next = (await request("hub.state")) as Snapshot;
      if (id === ref.current) {
        setData((old) => (old && old.revision > next.revision ? old : next));
        setIssue("");
      }
    } catch {
      setIssue("暂时无法连接本机服务，请检查 Agent Hub 是否已启动。");
    }
  }
  useEffect(() => {
    if (model) {
      ref.current++;
      return;
    }
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden && !model) void refresh();
    }, 10000);
    return () => clearInterval(timer);
  }, [model]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k" && !model) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [model]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  function go(i: number, p = "", f = "全部") {
    setTab(i);
    setSelected(p);
    setFilter(f);
    setSearch("");
    setMore(30);
    setMode("全部来源");
    setNav(false);
    shell.current?.scrollIntoView({ block: "start" });
  }
  if (!data)
    return (
      <main className="loading">
        {issue || "正在读取项目…"}
        <button onClick={refresh}>重新连接</button>
      </main>
    );
  const s = data;
  const { all, local, remote } = combine(s);
  const project = s.projects.find((p) => p.id === selected);
  const flowKey = project?.flowKey || selected;
  const links = [...new Set(remote.map((w) => w.order!.project))];
  const projects = s.projects.map((p) => ({
    key: p.id,
    name: p.name,
    item: p,
    flowKey: p.flowKey,
  }));
  const catalog = [
    ...projects,
    ...links
      .filter((k) => !projects.some((p) => p.flowKey === k))
      .map((k) => ({
        key: k,
        name: k.split("·")[0],
        flowKey: k,
        item: undefined,
      })),
  ];
  const matches = (w: Work, key: string, link: string) =>
    w.task ? w.task.projectId === key : w.order?.project === link;
  const chosen = all.filter((w) => !selected || matches(w, selected, flowKey));
  const testRows = chosen.filter(
    (w) =>
      ["审测中", "已完成", "受阻"].includes(group(w.stage)) ||
      w.events.some((e) => /退回/.test(e.action)),
  );
  const filtered = (tab === 5 ? testRows : tab === 6 ? remote : chosen).filter(
    (w) =>
      (filter === "全部" || group(w.stage) === filter) &&
      (mode === "全部来源" || (mode === "本地计划" ? !!w.task : !!w.order)) &&
      [
        w.title,
        w.project,
        w.stage,
        w.owner,
        w.order?.id,
        w.order?.description,
        w.task?.description,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  function open(w: Work) {
    setModel({ kind: "work", item: w });
  }
  function create(kind: string, id = project?.id) {
    if (kind === "project") return setModel({ kind: "project" });
    if (kind === "member") return setModel({ kind: "member" });
    if (!s.projects.length || (!id && selected)) {
      setNotice("请先新建或关联一个本地项目");
      return setModel({
        kind: "project",
        item: { flowKey: selected, name: selected.split("·")[0] },
      });
    }
    if (kind === "requirement")
      return setModel({ kind: "requirement", item: { projectId: id } });
    if (!s.requirements.some((r) => !id || r.projectId === id)) {
      setNotice("请先填写需求和验收标准");
      return create("requirement", id);
    }
    if (s.members.length < 3) {
      setNotice("请先添加开发、审核、测试三位不同成员");
      return create("member");
    }
    setModel({
      kind: "task",
      item: { projectId: id || s.requirements[0]?.projectId },
    });
  }
  async function save(kind: string, body: Record<string, unknown>) {
    const result = (await request("hub.change", {
      kind,
      data: body,
      revision: s.revision,
    }).catch((error: unknown) => {
      throw error instanceof Error ? error : new Error(String(error));
    })) as Omit<Snapshot, "flow">;
    ref.current++;
    const next: Snapshot = { ...result, flow: s.flow };
    setData(next);
    setModel(undefined);
    setNotice("已保存到本机");
    if (kind === "project") go(1, String(body.id || next.projects.at(-1)?.id));
    if (kind === "requirement") go(2, String(body.projectId));
    if (kind === "member") go(4);
    if (kind === "task") go(3, String(body.projectId));
    if (kind === "move") {
      go(3, project?.id || "");
      setModel({
        kind: "work",
        item: combine(next).local.find((w) => w.key === body.id)!,
      });
    }
  }
  const nextBtn = (i: number, text = "查看全部") => (
    <button className="link" onClick={() => go(i, selected)}>
      {text}
      <ArrowRight size={14} />
    </button>
  );
  const load = <Load s={s} tab={tab} nextBtn={nextBtn} open={open} />;
  const selectProject = (
    <select
      aria-label="选择项目"
      value={selected}
      onChange={(e) => go(tab, e.target.value)}
    >
      <option value="">全部项目</option>
      {catalog.map((p) => (
        <option key={p.key} value={p.key}>
          {p.item ? p.name : p.flowKey}
        </option>
      ))}
    </select>
  );
  const table = (
    <section className="panel">
      <div className="toolbar">
        {tab !== 6 && selectProject}
        <select
          aria-label="阶段筛选"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {filters.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        {tab !== 6 && (
          <select
            aria-label="来源筛选"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {["全部来源", "本地计划", "后台执行"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}

        {tab === 3 && (
          <button className="outline" onClick={() => setBoard(!board)}>
            {board ? "列表视图" : "看板视图"}
          </button>
        )}
        <small>共 {filtered.length} 单</small>
      </div>
      {tab === 3 && board ? (
        <Board rows={filtered} open={open} />
      ) : (
        <>
          <Rows rows={filtered.slice(0, more)} open={open} />
          {more < filtered.length && (
            <button className="page" onClick={() => setMore(more + 30)}>
              加载更多
            </button>
          )}
        </>
      )}
    </section>
  );
  const actions = ["project", "project", "requirement", "task", "member"];
  const primary = ["新建项目", "新建项目", "新建需求", "新建工单", "添加成员"];
  return (
    <div ref={shell} className={"shell" + (nav ? " expanded" : "")}>
      <aside>
        <div className="brand">
          <span>
            <Waypoints size={22} />
          </span>
          Agent Hub
        </div>
        <nav>
          {tabs.map((title, i) => {
            const Icon = icons[i];
            return (
              <button
                key={i}
                className={i === tab ? "selected" : ""}
                onClick={() => go(i)}
              >
                <Icon size={18} />
                {title}
                {i === 3 && <small>{all.length}</small>}
              </button>
            );
          })}
        </nav>
        <div className="shortcuts">
          <small>我的项目</small>
          {catalog.slice(0, 7).map((p, i) => (
            <button key={p.key} onClick={() => go(1, p.key)}>
              <i style={{ background: stageColor[(i + 1) % 5] }} />
              {p.name}
            </button>
          ))}
          <button onClick={() => create("project")}>
            <Plus size={14} />
            新建项目
          </button>
        </div>
        <div className="brandfoot">
          <Layers3 size={18} />
          <div>
            本机工作区<small>{s.flow.version || "本地模式"}</small>
          </div>
        </div>
      </aside>
      {nav && (
        <button
          className="shield"
          aria-label="关闭导航"
          onClick={() => setNav(false)}
        />
      )}
      <main>
        <header className="top">
          <button
            className="menu"
            aria-label="导航"
            onClick={() => setNav(!nav)}
          >
            <Menu size={20} />
          </button>
          <span className="crumb">
            <PanelLeft size={16} />
            工作空间 <ChevronRight size={13} /> <b>{tabs[tab]}</b>
          </span>
          <label className="search">
            <Search size={16} />
            <input
              type="search"
              ref={searchRef}
              placeholder="搜索工单、项目、成员"
              value={search}
              onChange={(e) => {
                if (![3, 5, 6].includes(tab)) go(3);
                setSearch(e.target.value);
              }}
            />
            <kbd>⌘ K</kbd>
          </label>
          <button
            className="sync"
            title="刷新数据"
            onClick={async () => {
              setSpinning(true);
              await refresh();
              setTimeout(() => setSpinning(false), 400);
            }}
          >
            <RefreshCw className={spinning ? "spin" : ""} size={16} />
            <span>{s.flow.connected ? "同步正常" : "本地模式"}</span>
          </button>
        </header>
        <div className="content">
          <div className="heading">
            <div>
              <h1>{tab === 0 ? "项目总览" : tabs[tab]}</h1>
              <small>{summaries[tab]}</small>
            </div>
            {primary[tab] && (
              <button className="primary" onClick={() => create(actions[tab])}>
                <Plus size={17} />
                {primary[tab]}
              </button>
            )}
          </div>
          {(issue || !s.flow.connected || !s.flow.details) && (
            <p className="warning">
              {issue ||
                (!s.flow.updated
                  ? "未连接 AgentTalk，可使用本地项目管理。"
                  : !s.flow.connected
                    ? "后台数据可能已过期，上次更新 " +
                      date(new Date(s.flow.updated * 1000).toISOString())
                    : "当前仅有看板摘要，工单明细不可用。")}
            </p>
          )}

          {tab === 0 && (
            <Overview
              {...{ all, go, open, nextBtn, load, filters, stageColor }}
              total={catalog.length}
            />
          )}
          {[1, 2, 4].includes(tab) && (
            <Planning
              {...{
                s,
                open,
                go,
                catalog,
                all,
                local,
                selected,
                setModel,
                load,
                selectProject,
                create,
                tab,
              }}
            />
          )}
          {tab === 3 && table}
          {tab === 5 && (
            <>
              <p className="hint">
                <CheckCheck size={16} />{" "}
                包含已进入审测、已退回、受阻和已验收的工单。点击查看流转证据。
              </p>
              {table}
            </>
          )}
          {tab === 6 && (
            <>
              {load}
              <section className="panel">
                <div className="panelhead">
                  <h3>待派任务</h3>
                  <small>仅列已审批、尚未分配的子项</small>
                </div>
                {s.flow.queue.length ? (
                  s.flow.queue.map((i) => (
                    <p key={i.id} className="pad">
                      {i.project} · 候选 {i.eligible.map(display).join(" / ")}
                    </p>
                  ))
                ) : (
                  <p className="hint pad">暂无已审批的待派子项</p>
                )}
              </section>
              {table}
            </>
          )}
        </div>
      </main>
      {model && (
        <Drawer
          key={JSON.stringify(model)}
          s={s}
          model={model}
          close={() => setModel(undefined)}
          edit={setModel}
          save={save}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
