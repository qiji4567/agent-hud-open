import type { ReactNode } from "react";
import { type Snapshot, type Work, type Project } from "./model";
import type { EditorState } from "./Editor";
type Props = {
  s: Snapshot;
  open: (w: Work) => void;
  go: (i: number, p?: string, f?: string) => void;
  catalog: { key: string; name: string; flowKey: string; item?: Project }[];
  all: Work[];
  local: Work[];
  selected: string;
  setModel: (e: EditorState) => void;
  load: ReactNode;
  selectProject: ReactNode;
  create: (kind: string, id?: string) => void;
  tab: number;
};
import { ArrowRight, Box, Plus } from "lucide-react";
import { Avatar, Badge, Bar, Empty, Rows } from "./Common";
export function Planning({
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
}: Props) {
  const person = (id: string) => s.members.find((m) => m.id === id)?.name || id;
  const matches = (w: Work, key: string, link: string) =>
    w.task ? w.task.projectId === key : w.order?.project === link;
  const reqs = s.requirements.filter(
    (r) => !selected || r.projectId === selected,
  );
  const openProject = (key: string) => (
    <button className="link" onClick={() => go(3, key)}>
      查看工单 <ArrowRight size={14} />
    </button>
  );
  const cardGrid = (
    <div className="projects">
      {catalog
        .filter((p) => !selected || selected === p.key)
        .map((p) => {
          const rows = all.filter((w) => matches(w, p.key, p.flowKey));
          const done = rows.filter((w) => w.stage === "已完成").length;
          const ratio = rows.length
            ? Math.round((100 * done) / rows.length)
            : 0;
          return (
            <article key={p.key} className="panel project">
              <div className="spread">
                <span className="appicon">
                  <Box size={20} />
                </span>
                <small>
                  {p.item ? "本地计划" : "后台项目"}{" "}
                  {p.flowKey && "· " + p.flowKey.split("·").at(-1)}
                </small>
              </div>
              <h2>{p.name}</h2>
              {p.item ? (
                <>
                  <p>{p.item.goal}</p>
                  <small>
                    负责人 {p.item.owner} · {p.item.due || "未设期限"}
                  </small>
                  <details open={!!selected}>
                    <summary>方案与改动范围</summary>
                    <p>{p.item.plan || "暂无详细方案"}</p>
                    <p>{p.item.scope || "未标注范围"}</p>
                  </details>
                </>
              ) : (
                <p>已同步后台任务，可建立项目计划并关联该项目。</p>
              )}
              <div className="spread">
                <small>
                  验收 {done} / {rows.length} 单
                </small>
                <b>{ratio}%</b>
              </div>
              <Bar value={ratio} />
              <div className="spread">
                {p.item ? (
                  <>
                    <button
                      className="link"
                      onClick={() =>
                        setModel({ kind: "project", item: p.item })
                      }
                    >
                      编辑
                    </button>
                    <button
                      className="link"
                      onClick={() => create("requirement", p.key)}
                    >
                      <Plus size={14} />
                      建需求
                    </button>
                    <button className="link" onClick={() => go(2, p.key)}>
                      需求{" "}
                      {
                        s.requirements.filter((r) => r.projectId === p.key)
                          .length
                      }
                    </button>
                  </>
                ) : (
                  <button
                    className="link"
                    onClick={() =>
                      setModel({
                        kind: "project",
                        item: { name: p.name, flowKey: p.flowKey },
                      })
                    }
                  >
                    建立计划
                  </button>
                )}
                {openProject(p.key)}
              </div>
            </article>
          );
        })}
    </div>
  );
  return (
    <>
      {" "}
      {tab === 1 && (
        <>
          {selectProject}
          {catalog.length ? (
            cardGrid
          ) : (
            <Empty text="新建第一个项目，开始制定计划" />
          )}
        </>
      )}
      {tab === 2 && (
        <>
          {selectProject}
          <div className="stack">
            {!reqs.length && (
              <Empty text="暂无需求，点击新建需求填写明细和验收标准" />
            )}
            {reqs.map((r) => (
              <article className="panel project" key={r.id}>
                <small>
                  {s.projects.find((p) => p.id === r.projectId)?.name} ·{" "}
                  {r.priority}
                </small>
                <h2>{r.title}</h2>
                <p>{r.description}</p>
                <small>验收标准</small>
                <p>{r.criteria}</p>
                <div className="spread">
                  <button
                    className="link"
                    onClick={() => setModel({ kind: "requirement", item: r })}
                  >
                    编辑需求
                  </button>
                  <button
                    className="outline"
                    onClick={() =>
                      s.members.length < 3
                        ? create("task", r.projectId)
                        : setModel({
                            kind: "task",
                            item: {
                              projectId: r.projectId,
                              requirementId: r.id,
                            },
                          })
                    }
                  >
                    <Plus size={15} />
                    拆分工单
                  </button>
                </div>
                {local.some((w) => w.task?.requirementId === r.id) && (
                  <Rows
                    rows={local.filter((w) => w.task?.requirementId === r.id)}
                    open={open}
                  />
                )}
              </article>
            ))}
          </div>
        </>
      )}
      {tab === 4 && (
        <>
          <div className="projects">
            {s.members.map((m) => {
              const assigned = local.filter((w) =>
                [w.task?.owner, w.task?.reviewer, w.task?.tester].includes(
                  m.id,
                ),
              );
              return (
                <article className="panel project" key={m.id}>
                  <div className="spread">
                    <Avatar name={m.name} />
                    <button
                      className="link"
                      onClick={() => setModel({ kind: "member", item: m })}
                    >
                      编辑
                    </button>
                  </div>
                  <h2>{person(m.id)}</h2>
                  <p>{m.role}</p>
                  <small>
                    参与 {assigned.length} · 已完成{" "}
                    {assigned.filter((w) => w.stage === "已完成").length}
                  </small>
                  {assigned.map((w) => (
                    <button
                      className="follow"
                      key={w.key}
                      onClick={() => open(w)}
                    >
                      <span>
                        {w.title}
                        <small>
                          {w.task?.owner === m.id
                            ? w.task.dispatch
                              ? "跟进"
                              : "开发"
                            : w.task?.tester === m.id
                              ? "测试"
                              : "审核"}
                        </small>
                      </span>
                      <Badge stage={w.stage} />
                    </button>
                  ))}
                </article>
              );
            })}
          </div>
          {!s.members.length && (
            <Empty text="添加本机成员，分别指定开发、审核和测试职责" />
          )}
          {load}
        </>
      )}
    </>
  );
}
