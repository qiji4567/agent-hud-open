import { HUDArtwork } from "@agent-hud/hud/HUDArtwork";
import { ChevronRight, Inbox as EmptyIcon } from "lucide-react";
import { date, group, names, type Work, type Entry } from "./model";
import { dueHint } from "./dueHint";
export function Deadline({ work }: { work: Work }) {
  const due = work.task?.due;
  if (!due) return null;
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  const hint = dueHint(due, today, work.stage === "已完成");
  return (
    <small className={hint ? "deadline" : undefined}>
      {hint ? hint + " · " : "截止 "}
      {due}
    </small>
  );
}
export function Avatar({ name }: { name: string }) {
  const client = Object.keys(names).find(
    (k) => names[k] === name || k === name,
  );
  return (
    <span className={"avatar " + (client ? "bot" : "")}>
      {client ? (
        <HUDArtwork
          source={client === "qoder-cn" ? "Qoder" : names[client]}
          light
          size={18}
        />
      ) : name.startsWith("成员-") ? (
        name.slice(-2).toUpperCase()
      ) : (
        name.slice(0, 1) || "?"
      )}
    </span>
  );
}
export function Badge({ stage }: { stage: string }) {
  return (
    <span className="badge" data-group={group(stage)}>
      {stage}
    </span>
  );
}
export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <EmptyIcon size={24} />
      {text}
    </div>
  );
}
export function Bar({ value }: { value: number }) {
  return (
    <div className="bar">
      <i style={{ width: value + "%" }} />
    </div>
  );
}
export function Rows({
  rows,
  open,
}: {
  rows: Work[];
  open: (w: Work) => void;
}) {
  if (!rows.length) return <Empty text="这里暂无匹配的工单" />;
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>工单 / 项目</th>
            <th>执行人</th>
            <th>当前阶段</th>
            <th>最近更新</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((w) => (
            <tr key={w.key} onClick={() => open(w)}>
              <td>
                <button className="rowtitle">{w.title}</button>
                <small>
                  {w.order
                    ? "#" + w.order.id
                    : w.delivery
                      ? "智能体工单"
                      : "本地计划"}{" "}
                  · {w.project}
                  {w.task ? " · " + w.task.priority : ""}
                </small>
                <Deadline work={w} />
              </td>
              <td>
                <div className="who">
                  <Avatar name={w.owner} />
                  <span title={w.owner}>{w.owner || "待核实"}</span>
                </div>
              </td>
              <td>
                <Badge stage={w.stage} />
                {w.task?.dispatch && (
                  <small>互审 · {names[w.task.dispatch.peer]}</small>
                )}
                {w.stage === "开发中" && <small>{w.task?.progress}%</small>}
              </td>
              <td className="time">{date(w.events.at(-1)?.at)}</td>
              <td>
                <ChevronRight size={15} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Timeline({ events }: { events: Entry[] }) {
  return (
    <div className="timeline">
      {events
        .slice()
        .reverse()
        .map((e, i) => (
          <div key={i}>
            <strong>{e.action}</strong>
            <small>
              {date(e.at)} · {e.actor}
              {e.round ? " · 第 " + e.round + " 轮" : ""}
            </small>
            {e.note && <p>{e.note}</p>}
          </div>
        ))}
    </div>
  );
}
