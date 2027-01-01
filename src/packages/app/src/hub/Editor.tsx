import {
  useState,
  type FormEvent,
  type ReactNode,
  useRef,
  useEffect,
} from "react";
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
import { Badge, Bar, Timeline } from "./Common";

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
  function input(
    key: string,
    label: string,
    type = "text",
    optional = false,
    placeholder = "",
  ) {
    const v = String(values[key] ?? "");
    return (
      <label>
        {label}
        {optional && <em>选填</em>}
        {type === "area" ? (
          <textarea
            maxLength={8000}
            name={key}
            defaultValue={v}
            required={!optional}
            placeholder={placeholder}
          />
        ) : (
          <input
            maxLength={160}
            type={type}
            name={key}
            defaultValue={v}
            required={!optional}
            placeholder={placeholder}
          />
        )}
      </label>
    );
  }
  const select = (
    key: string,
    label: string,
    rows: { id: string; name: string }[],
    def = "",
    optional = false,
  ) => (
    <label key={key === "requirementId" ? project : key}>
      {label}
      <select
        required={!optional}
        name={key}
        defaultValue={String(values[key] ?? def)}
      >
        <option value="">{optional ? "不关联" : "请选择"}</option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </label>
  );
  const pair = (a: ReactNode, b: ReactNode) => (
    <div className="pair">
      {a}
      {b}
    </div>
  );
  const detail = (label: string, v?: string) =>
    v ? (
      <section>
        <small>{label}</small>
        <p>{v}</p>
      </section>
    ) : null;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body: Record<string, unknown> = Object.fromEntries(
      new FormData(e.currentTarget),
    );
    if (values.id) body.id = values.id;
    if (current) {
      body.id = current.id;
      body.status = move;
      if (body.progress !== undefined) body.progress = Number(body.progress);
    }
    setBusy(true);
    setError("");
    try {
      await save(current ? "move" : kind, body);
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
  const editable = !w || (current && currentStep >= 0 && currentStep < 5);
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
              {input("title", titles[kind] + "标题")}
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
                  {ext ? "后台只读 · #" + ext.id : "本地计划"} · 第{" "}
                  {ext?.round ?? current?.round} 轮
                </small>
              </div>
              <h2>{w.title}</h2>
              {detail("项目", ext?.project || w.project)}
              {current && (
                <>
                  <Bar value={current.progress} />
                  <small>
                    开发进度 {current.progress}% · {current.priority} ·{" "}
                    {current.due || "未设期限"}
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
                detail("执行人", w.owner),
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
              {current && editable && (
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
            <button className="primary" disabled={busy}>
              {busy
                ? "保存中…"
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
