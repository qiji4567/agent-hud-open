import type { ReactNode } from "react";
import {
  Activity,
  ArrowUpRight,
  ChartNoAxesCombined,
  CircleCheck,
  ClipboardCheck,
  FolderKanban,
} from "lucide-react";
import { Badge, Rows } from "./Common";
import { group, type Work } from "./model";
export function Overview({
  all,
  go,
  open,
  total,
  nextBtn,
  load,
  filters,
  stageColor,
}: {
  all: Work[];
  go: (i: number, p?: string, f?: string) => void;
  open: (w: Work) => void;
  total: number;
  nextBtn: (i: number) => ReactNode;
  load: ReactNode;
  filters: string[];
  stageColor: string[];
}) {
  const active = all.filter((w) => group(w.stage) !== "已完成");
  const counted = (g: string) => all.filter((w) => group(w.stage) === g).length;
  let end = 0;
  const segments = filters.slice(1).map((f, i) => {
    const start = end;
    end += (100 * counted(f)) / (all.length || 1);
    return stageColor[i] + " " + start + "% " + end + "%";
  });
  return (
    <>
      <div className="metrics">
        {[
          ["项目总数", total, FolderKanban, 1, "全部"],
          ["开发与执行", counted("进行中"), Activity, 3, "进行中"],
          ["待审测与验收", counted("审测中"), ClipboardCheck, 3, "审测中"],
          ["已完成工单", counted("已完成"), CircleCheck, 3, "已完成"],
        ].map(([label, value, Icon, to, f], i) => {
          const Glyph = Icon as typeof Activity;
          return (
            <button
              className="metric"
              key={i}
              onClick={() => go(Number(to), "", String(f))}
            >
              <span className={"metricicon c" + i}>
                <Glyph size={21} />
              </span>
              <div>
                <small>{String(label)}</small>
                <strong>{Number(value)}</strong>
              </div>
              <ArrowUpRight size={15} />
            </button>
          );
        })}
      </div>
      <div className="dashboard">
        <div className="stack">
          <section className="panel">
            <div className="panelhead">
              <h3>近期工单</h3>
              {nextBtn(3)}
            </div>
            <Rows rows={all.slice(0, 7)} open={open} />
          </section>
          <section className="panel">
            <div className="panelhead">
              <h3>需要跟进</h3>
              <small>
                {
                  active.filter(
                    (w) => w.order?.follow || group(w.stage) === "受阻",
                  ).length
                }{" "}
                单
              </small>
            </div>
            {active
              .filter((w) => w.order?.follow || group(w.stage) === "受阻")
              .slice(0, 6)
              .map((w) => (
                <button key={w.key} className="follow" onClick={() => open(w)}>
                  <span>
                    {w.title}
                    <small>{w.order?.next || "需上级复核"}</small>
                  </span>
                  <Badge stage={w.stage} />
                </button>
              ))}
          </section>
        </div>
        <div className="stack">
          <section className="panel breakdown">
            <div className="panelhead">
              <h3>工单分布</h3>
              <ChartNoAxesCombined size={18} />
            </div>
            <div className="ringwrap">
              <div
                className="ring"
                style={{
                  background: all.length
                    ? "conic-gradient(" + segments.join(",") + ")"
                    : undefined,
                }}
              >
                <div>
                  <strong>{all.length}</strong>
                  <small>工单总数</small>
                </div>
              </div>
              <div className="legend">
                {filters.slice(1).map((f, i) => (
                  <button key={f} onClick={() => go(3, "", f)}>
                    <i style={{ background: stageColor[i] }} />
                    {f}
                    <b>{counted(f)}</b>
                  </button>
                ))}
              </div>
            </div>
          </section>
          {load}
        </div>
      </div>
    </>
  );
}
