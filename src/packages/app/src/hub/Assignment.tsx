import { useState } from "react";
import { display, type Work, type Order } from "./model";
import { Badge } from "./Common";

const clients = ["qoder", "cursor", "grok", "qoder-cn"];
export function Assignment() {
  const [dev, setDev] = useState("");
  return (
    <>
      <h3>分派智能体</h3>
      <div className="pair">
        <label>
          开发组
          <select
            name="developer"
            required
            value={dev}
            onChange={(e) => setDev(e.target.value)}
          >
            <option value="">选择开发组</option>
            {clients.map((c) => (
              <option key={c} value={c}>
                {display(c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          异组代码审核
          <select name="peer" key={dev} required defaultValue="">
            <option value="">选择审核组</option>
            {clients
              .filter((c) => c !== dev)
              .map((c) => (
                <option key={c} value={c}>
                  {display(c)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <label>
        提案语言
        <select name="language">
          <option value="TS">TypeScript</option>
          <option value="RUST">Rust</option>
          <option value="PYTHON">Python</option>
          <option value="SWIFT">Swift</option>
        </select>
      </label>
      <label>
        脱敏开发说明
        <textarea
          required
          maxLength={3000}
          name="brief"
          placeholder="填写可公开的接口、改动边界、示例输入与预期结果。请勿粘贴私有源码、路径或凭据。"
        />
      </label>
      <p className="hint">
        主管核准后，开发组收到这段说明，审核组另收对应轮次的代码提案。工单登记的成员仍负责跟进、独立复核和测试。后台不会自动合入代码。
      </p>
      <label className="consent">
        <input name="confirmed" type="checkbox" required />
        我已核对外发范围，确认提交后锁定本单及关联计划
      </label>
    </>
  );
}

export function Delivery({ work }: { work: Work }) {
  const a = work.task!.dispatch!;
  const { dev, audit, conflict } = work.delivery!;
  const phase = (label: string, client: string, order?: Order) => (
    <section className="delivery-phase">
      <div className="spread">
        <strong>
          {label} · {display(client)}
        </strong>
        <Badge
          stage={
            order?.stage ||
            (label === "开发"
              ? "待主管审批"
              : dev &&
                  ["submitted", "reviewed", "tested", "accepted"].includes(
                    dev.status || "",
                  )
                ? "待互审审批"
                : "等待开发交回")
          }
        />
      </div>
      {order && (
        <>
          <small>
            #{order.id} · 第 {order.round} 轮 · {order.children} 个原生子回执
          </small>
          {order.round > 1 && order.status === "pending" && (
            <p>上轮未通过，等待按原单返修</p>
          )}
          {order.next && <p>{order.next}</p>}
        </>
      )}
    </section>
  );
  return (
    <>
      <h3>智能体分工</h3>
      <small>
        {a.job} · {a.language}
      </small>
      {conflict || work.stage === "派工待核对" ? (
        <p role="alert">后台连接、版本或组别待核对，请以原单为准。</p>
      ) : (
        <>
          {phase("开发", a.developer, dev)}
          {phase("互审", a.peer, audit)}
          {audit && (
            <small>
              互审核对开发第 {audit.inspectedRound} 轮 · 基线{" "}
              {dev?.baseline?.slice(0, 8)}
            </small>
          )}
          <p className="hint">
            {work.stage === "已完成"
              ? "两单均已验收。代码合入与部署另行核实。"
              : "进度按后台签收、交回、审核、测试和验收记录更新。申请待主管核准时不会调用模型。"}
          </p>
        </>
      )}
      <details>
        <summary>脱敏开发说明</summary>
        <p>{a.brief}</p>
      </details>
    </>
  );
}
