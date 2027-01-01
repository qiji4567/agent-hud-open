import type { ReactNode } from "react";
export function editorFields(values: Record<string, unknown>, project: string) {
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
  return { input, select, pair, detail };
}
