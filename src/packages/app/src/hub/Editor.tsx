import { editorFields } from "./EditorFields";
import { useState, type FormEvent, useRef, useEffect } from "react";
import { Assignment, Delivery } from "./Assignment";
import { splitTitles } from "./splitTitles";
import { X } from "lucide-react";
import {
  steps,
  type Snapshot,
  type Member,
  type Task,
  type Project,
  type Requirement,
  type Work,
  display,
} from "./model";
import { Badge, Bar, Timeline, Deadline } from "./Common";

export type EditorState =
  | { kind: "project"; item?: Partial<Project> }
  | { kind: "member"; item?: Member }
  | { kind: "requirement"; item?: Partial<Requirement> }
  | { kind: "task"; item?: Partial<Task> }
  | { kind: "work"; item: Work };
const titles = {
  project: "项目",
  member: "成员",
  requirement: "需求",
  task: "工单",
  work: "工单详情",
};
const actions = ["开始开发", "提交审核", "审核通过", "测试通过", "验收通过"];
export function Drawer({
  model,
  s,
  save,
  close,
  edit,
}: {
  model: EditorState;
  s: Snapshot;
  save: (kind: string, data: Record<string, unknown>) => Promise<void>;
  close: () => void;
  edit: (e: EditorState) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [bulk, setBulk] = useState(false);
  const [lines, setLines] = useState("");
  const titlesToCreate = splitTitles(lines);
  const [assign, setAssign] = useState(false);
  const [busy, setBusy] = useState(false);
  const [project, setProject] = useState(
    (model.kind === "task" || model.kind === "requirement"
      ? model.item?.projectId
      : null) ||
      s.projects[0]?.id ||
      "",
  );
  const w = model.kind === "work" ? model.item : null;
  const current = w?.task;
  const ext = w?.order;
  const values: Record<string, unknown> = { ...model.item };
  const currentStep = steps.indexOf(current?.status || "");
  const [move, setMove] = useState(steps[currentStep + 1] || "");
  const isReturn = move === "开发中" && currentStep > 1;
  const person = (id?: string) =>
    s.members.find((m) => m.id === id)?.name || display(id || "");
  const kind = model.kind;
  const heading = w
    ? titles.work
    : (values.id ? "编辑" : kind === "member" ? "添加" : "新建") + titles[kind];
  const byProject = s.requirements.filter((r) => r.projectId === project);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const { input, select, pair, detail } = editorFields(values, project);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body: Record<string, unknown> = Object.fromEntries(
      new FormData(e.currentTarget),
    );
    if (bulk) body.titles = titlesToCreate;
    if (values.id) body.id = values.id;
    if (current) {
      body.id = current.id;
      if (assign) body.confirmed = body.confirmed === "on";
      else body.status = move;
      if (body.progress !== undefined) body.progress = Number(body.progress);
    }
    setBusy(true);
    setError("");
    try {
      await save(
        bulk ? "split" : assign ? "dispatch" : current ? "move" : kind,
        body,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const flowKeys = [...new Set(s.flow.orders.map((o) => o.project))].filter(
    (k) => !s.projects.some((p) => p.flowKey === k && p.id !== values.id),
  );
  if (values.flowKey && !flowKeys.includes(String(values.flowKey)))
    flowKeys.push(String(values.flowKey));
  const req = s.requirements.find((r) => r.id === current?.requirementId);
  const editable =
    !w || (current && !current.dispatch && currentStep >= 0 && currentStep < 5);
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label={heading}
    >
      <header>
        <h2>{heading}</h2>
        <button aria-label="关闭" onClick={close} disabled={busy}>
          <X size={20} />
        </button>
      </header>
      <form onSubmit={submit}>
        <div className="fields">
          {kind === "project" && (
            <>
              {input("name", "项目名称")}
              {pair(
                input("owner", "项目负责人"),
                input("due", "截止日期", "date", true),
              )}
              {input(
                "goal",
                "项目目标",
                "area",
                false,
                "要解决什么问题？怎样衡量交付结果？",
              )}
              {input(
                "plan",
                "实施方案",
                "area",
                true,
                "里程碑、分工、前置依赖与交付物",
              )}
              {input(
                "scope",
                "改动范围",
                "area",
                true,
                "允许修改的模块和禁止变更的边界",
              )}
              {select(
                "flowKey",
                "关联后台项目",
                flowKeys.map((id) => ({ id, name: id })),
                "",
                true,
              )}
              <p className="hint">
                关联后可一起查看实际执行进度，原后台工单保持只读。
              </p>
            </>
          )}
          {kind === "member" && (
            <>
              {input("name", "成员名称")}
              {input(
                "role",
                "角色与职责",
                "text",
                false,
                "例如前端开发、代码审核或质量验证",
              )}
              <p className="hint">
                成员用于本机分工，姓名不会作为客户端的签收凭据。
              </p>
            </>
          )}
          {(kind === "requirement" || kind === "task") && (
            <>
              <label>
                所属项目
                <select
                  name="projectId"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  required
                >
                  {s.projects
                    .filter((p) => !values.id || p.id === project)
                    .map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              {kind === "task" &&
                select(
                  "requirementId",
                  "关联需求",
                  byProject.map((r) => ({ id: r.id, name: r.title })),
                )}
              {kind === "task" && !byProject.length && (
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    edit({ kind: "requirement", item: { projectId: project } })
                  }
                >
                  先为该项目建立需求
                </button>
              )}
              {kind === "task" && !values.id && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setBulk(!bulk);
                    setError("");
                  }}
                >
                  {bulk ? "返回单张工单" : "按行批量拆分"}
                </button>
              )}
              {bulk ? (
                <>
                  <label>
                    工单标题 · 每行一条
                    <textarea
                      required
                      maxLength={8000}
                      value={lines}
                      placeholder={"编写开发方案\n实现接口\n验收异常路径"}
                      onChange={(e) => setLines(e.target.value)}
                    />
                  </label>
                  <section className="split-list">
                    <strong>预览 · {titlesToCreate.length} / 20</strong>
                    <p>
                      忽略空行和重复标题，区分大小写。下方职责和范围应用于整批，可在派工前逐单修改。
                    </p>
                    {titlesToCreate.length > 20 && (
                      <p role="alert">每批最多创建 20 张工单</p>
                    )}
                    <ol>
                      {titlesToCreate.slice(0, 20).map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ol>
                  </section>
                </>
              ) : (
                input("title", titles[kind] + "标题")
              )}
              {input(
                "description",
                kind === "task" ? "工作描述" : "需求明细",
                "area",
              )}
              {kind === "requirement"
                ? input("criteria", "验收标准", "area")
                : input("scope", "改动范围与交付物", "area")}
              {pair(
                select(
                  "priority",
                  "优先级",
                  ["P0", "P1", "P2", "P3"].map((id) => ({ id, name: id })),
                  "P2",
                ),
                kind === "task" && input("due", "截止日期", "date", true),
              )}
              {kind === "task" && (
                <>
                  {select("owner", "执行人", s.members)}
                  {pair(
                    select("reviewer", "审核人", s.members),
                    select("tester", "测试人", s.members),
                  )}
                  <p className="hint">
                    三项职责必须分开。这里只登记计划，不会自动调用模型或代替成员签收。
                  </p>
                </>
              )}
            </>
          )}
          {w && (
            <>
              <div className="spread">
                <Badge stage={w.stage} />
                <small>
                  {ext
                    ? "后台只读 · #" + ext.id
                    : w.delivery
                      ? "智能体工单"
                      : "本地计划"}{" "}
                  · 第 {ext?.round ?? w.delivery?.dev?.round ?? current?.round}{" "}
                  轮
                </small>
              </div>
              <h2>{w.title}</h2>
              {detail("项目", ext?.project || w.project)}
              <Deadline work={w} />
              {w.delivery && <Delivery work={w} />}
              {current && !current.dispatch && (
                <>
                  <Bar value={current.progress} />
                  <small>
                    开发进度 {current.progress}% · {current.priority}
                  </small>
                  {currentStep === 0 && (
                    <button
                      className="link"
                      type="button"
                      onClick={() => edit({ kind: "task", item: current })}
                    >
                      编辑与重新分配
                    </button>
                  )}
                </>
              )}
              {detail("关联需求", req?.title)}
              {detail(
                "描述",
                current?.description || ext?.description || ext?.summary,
              )}
              {detail("改动范围", current?.scope || ext?.scope)}
              {detail("方案", ext?.plan)}
              {detail("影响与依赖", ext?.impact)}
              {detail("验收标准", req?.criteria || ext?.criteria)}
              {pair(
                detail(
                  current?.dispatch ? "跟进人" : "执行人",
                  current?.dispatch ? person(current.owner) : w.owner,
                ),
                detail(
                  "负责人",
                  ext?.director ||
                    s.projects.find((p) => p.id === current?.projectId)?.owner,
                ),
              )}
              {pair(
                detail("审核人", person(current?.reviewer || ext?.reviewer)),
                detail("测试人", person(current?.tester || ext?.tester)),
              )}
              {ext && (
                <>
                  {detail("下一步", ext.next)}
                  <p className="hint">
                    本轮已核实 {ext.children} 个原生子回执。后台记录由 AgentTalk
                    管理。
                  </p>
                </>
              )}
              {current &&
                editable &&
                currentStep === 0 &&
                (s.projects.find((p) => p.id === current.projectId)?.flowKey ? (
                  <>
                    <button
                      className="outline"
                      type="button"
                      onClick={() => {
                        setAssign(!assign);
                        setError("");
                      }}
                    >
                      {assign ? "返回手动登记" : "分派智能体"}
                    </button>
                    {assign &&
                      (s.canRequest && s.flow.connected && s.flow.details ? (
                        <Assignment />
                      ) : (
                        <p role="alert">请在连接后台的正式桌面版提交申请。</p>
                      ))}
                  </>
                ) : (
                  <p className="hint">
                    先在项目里关联后台项目，即可分派给开发和互审智能体。
                  </p>
                ))}
              {current && editable && !assign && (
                <>
                  <h3>登记进度</h3>
                  <label>
                    本次操作
                    <select
                      value={move}
                      onChange={(e) => setMove(e.target.value)}
                    >
                      <option value={steps[currentStep + 1]}>
                        {actions[currentStep]}
                      </option>
                      {currentStep >= 1 && (
                        <option value="开发中">
                          {currentStep === 1 ? "更新进度" : "退回返修"}
                        </option>
                      )}
                    </select>
                  </label>
                  {move === "开发中" && (
                    <label>
                      开发进度（0–99%）
                      <input
                        type="number"
                        name="progress"
                        min="0"
                        max="99"
                        defaultValue={isReturn ? 0 : current.progress}
                        required
                      />
                    </label>
                  )}
                  {isReturn && current.round >= 3 && (
                    <p role="alert">本次是第三次退回，将冻结工单。</p>
                  )}
                  {input(
                    "note",
                    isReturn ? "退回原因与修改要求" : "操作说明与证据",
                    "area",
                    false,
                    isReturn
                      ? "复现方法、预期、实测、修改边界与复测标准"
                      : "记录版本、执行结果、测试依据或证据位置",
                  )}
                  <p className="hint">以本机记录保存，不代表真实成员签字。</p>
                </>
              )}
              <h3>流转记录</h3>
              <Timeline events={w.events} />
            </>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <button
            type="button"
            className="outline"
            onClick={close}
            disabled={busy}
          >
            {editable ? "取消" : "关闭"}
          </button>
          {editable && (
            <button
              className="primary"
              disabled={
                busy ||
                (bulk &&
                  (!titlesToCreate.length || titlesToCreate.length > 20)) ||
                (assign &&
                  !(s.canRequest && s.flow.connected && s.flow.details))
              }
            >
              {busy
                ? "保存中…"
                : bulk
                  ? "创建 " + titlesToCreate.length + " 张工单"
                  : assign
                    ? "提交派工申请"
                    : current
                      ? "登记结果"
                      : values.id
                        ? "保存修改"
                        : heading}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
