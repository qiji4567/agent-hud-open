import { type Work, group, display } from "./model";
import { Avatar, Badge, Bar } from "./Common";
import { useState } from "react";
export function Board({
  rows,
  open,
}: {
  rows: Work[];
  open: (w: Work) => void;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  return (
    <div className="board">
      {["待开始", "进行中", "审测中", "受阻", "已完成"].map((stage) => {
        const items = rows.filter((w) => group(w.stage) === stage);
        const visible = expanded.includes(stage) ? items : items.slice(0, 10);
        return (
          <section key={stage}>
            <div className="spread">
              <Badge stage={stage} />
              <small>{items.length}</small>
            </div>
            {visible.map((w) => (
              <button key={w.key} onClick={() => open(w)} className="tile">
                <small>
                  {w.project} · {w.order ? "#" + w.order.id : w.task?.priority}
                </small>
                <strong>{w.title}</strong>
                {w.task?.dispatch ? (
                  <small>互审 · {display(w.task.dispatch.peer)}</small>
                ) : (
                  w.task && (
                    <>
                      <Bar value={w.task.progress} />
                      <small>
                        开发 {w.task.progress}% · {w.task.due || "无截止日期"}
                      </small>
                    </>
                  )
                )}
                <span className="who">
                  <Avatar name={w.owner} />
                  <span>{w.owner}</span>
                </span>
                <Badge stage={w.stage} />
              </button>
            ))}
            {items.length > visible.length && (
              <button
                className="link"
                onClick={() => setExpanded([...expanded, stage])}
              >
                展开剩余 {items.length - visible.length} 单
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
