import type { ReactNode } from "react";
import { Avatar, Empty } from "./Common";
import { combine, display, type Snapshot, type Work } from "./model";
const timing = (ms: number) =>
  ms >= 1000 ? (ms / 1000).toFixed(3) + " 秒" : ms + " 毫秒";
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
  const { remote } = combine(s);
  const rows = remote
    .filter((w) => w.order?.handoff)
    .sort((a, b) => b.order!.id - a.order!.id);
  return (
    <>
      {load}
      <section className="panel">
        <div className="panelhead">
          <h3>最近续领</h3>
          <small>同批次 · 同一执行组</small>
        </div>
        {rows.slice(0, 10).map((w) => {
          const item = w.order!.handoff!;
          return (
            <button className="follow" key={w.key} onClick={() => open(w)}>
              <span>
                {item.client ? display(item.client) : w.owner} · {item.from} →{" "}
                {w.title}
                <small>{w.project} · 首轮交回至下一单</small>
              </span>
              <span>
                建单 {timing(item.create)}
                <small>
                  开工 {item.start === null ? "待确认" : timing(item.start)}
                </small>
              </span>
            </button>
          );
        })}
        {!rows.length && <Empty text="暂未收到同批次连续派发记录" />}
        <p className="hint pad">
          按后台事件计时，开工包括预检等待。子成员签收和验收结论以工单详情为准。
        </p>
      </section>
    </>
  );
}
