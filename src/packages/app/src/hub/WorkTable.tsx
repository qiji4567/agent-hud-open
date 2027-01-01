import type { ReactNode } from "react";
import type { Work } from "./model";
import { Board } from "./Board";
import { Rows } from "./Common";
type Props = {
  tab: number;
  selectProject: ReactNode;
  filter: string;
  setFilter: (value: string) => void;
  filters: string[];
  mode: string;
  setMode: (value: string) => void;
  board: boolean;
  setBoard: (value: boolean) => void;
  filtered: Work[];
  open: (w: Work) => void;
  more: number;
  setMore: (n: number) => void;
};
export function WorkTable({
  tab,
  selectProject,
  filter,
  setFilter,
  filters,
  mode,
  setMode,
  board,
  setBoard,
  filtered,
  open,
  more,
  setMore,
}: Props) {
  return (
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
}
