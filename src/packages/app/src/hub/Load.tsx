import type { ReactNode } from "react";
import { Avatar, Empty, Rows } from "./Common";
import { combine, display, type Snapshot, type Work } from "./model";
import { elapsedLabel as timing } from "./elapsedLabel";
export function Load({
  s,
  tab,
  nextBtn,
  open,
}: {
  s: Snapshot;
  tab: number;
  nextBtn: (i: number, text: string) => ReactNode;
  open: (w: Work) => void;
}) {
  const load = (
    <section className="panel">
      <div className="panelhead">
        <h3>智能体负载</h3>
        {tab !== 6 && nextBtn(6, "调度详情")}
      </div>
      {s.flow.leaders.length ? (
        s.flow.leaders.map((l) => (
          <div key={l.client} className="leader">
            <Avatar name={display(l.client)} />
            <div>
              <b>{display(l.client)}</b>
              {tab === 6 && (
                <small>
                  {l.next} · {l.status}
                </small>
              )}
            </div>
            <span className={l.active ? "on" : ""}>
              {l.active
                ? l.running + " 执行 · " + l.pending + " 待签"
                : "无在途单"}
            </span>
          </div>
        ))
      ) : (
        <Empty text="暂未连接调度后台" />
      )}
      <p className="hint pad">只统计外部组在途工单。无单不代表客户端在线。</p>
    </section>
  );

  if (tab !== 6) return load;
  const { remote, local } = combine(s);
  const approvals = local.filter(
    (w) => w.stage === "待主管审批" || w.stage === "待互审审批",
  );
  const rows = remote
    .filter((w) => w.order?.handoff)
    .sort((a, b) => b.order!.id - a.order!.id);
  return (
    <>
      {load}
      {approvals.length > 0 && (
        <section className="panel">
          <div className="panelhead">
            <h3>待主管核准 · {approvals.length}</h3>
            <small>按项目核准开发或互审</small>
          </div>
          <Rows rows={approvals} open={open} />
        </section>
      )}
      <section className="panel">
        <div className="panelhead">
          <h3>最近续领</h3>
          <small>同批次 · 同一执行组</small>
        </div>
        {rows.slice(0, 10).map((w) => {
          const item = w.order!.handoff!;
          const events = w.events.filter((e) => e.round === 1);
          const elapsed = (action: string) => {
            const event = events.find((e) =>
              e.action.startsWith(action + " · #"),
            );
            if (!event || !events[0]) return "待确认";
            return timing(
              item.create + Date.parse(event.at) - Date.parse(events[0].at),
            );
          };
          const failed = events.some((e) => e.action.startsWith("执行失败"));
          return (
            <button className="follow" key={w.key} onClick={() => open(w)}>
              <span>
                {item.client ? display(item.client) : w.owner} · {item.from} →{" "}
                {w.title}
                <small>{w.project} · 首轮交回至下一单</small>
              </span>
              <span>
                建单 {timing(item.create)} · 签收 {elapsed("已签收")}
                <small>
                  开工 {item.start === null ? "待确认" : timing(item.start)} ·{" "}
                  {failed ? "首轮未通过" : "交回 " + elapsed("已交回")}
                </small>
              </span>
            </button>
          );
        })}
        {!rows.length && <Empty text="暂未收到同批次连续派发记录" />}
        <p className="hint pad">
          从上一单交回起计时。签收和开工为调度后台事件，真实子任务回执与验收结果请查看工单详情。
        </p>
      </section>
    </>
  );
}
