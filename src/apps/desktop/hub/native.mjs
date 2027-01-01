// One request per process. Only the packaged host selects the profile.
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFlow } from "./flow.mjs";
import { openStore } from "./store.mjs";

function exactKeys(value, keys) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function request(input) {
  if (input.length > 100000) throw new Error("记录过长");
  const message = JSON.parse(input);
  if (!exactKeys(message, ["method", "params"]))
    throw new Error("请求格式无效");
  const { method, params } = message;
  const read = method === "hub.state";
  if (
    (!read && method !== "hub.change") ||
    !exactKeys(params, read ? [] : ["kind", "data", "revision"])
  ) {
    throw new Error("不支持的项目管理请求");
  }
  const home = homedir();
  const directory = join(home, "Library/Application Support/Agent Hub");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const store = openStore(
    join(
      directory,
      process.argv[2] === "--demo" ? "demo.sqlite" : "projects.sqlite",
    ),
  );
  try {
    if (read)
      return {
        ...store.snapshot(),
        flow: readFlow(home),
        canRequest: process.argv[2] !== "--demo",
      };
    if (params.kind === "dispatch") {
      const snapshot = store.snapshot();
      const task = snapshot.tasks.find((t) => t.id === params.data?.id);
      const project = snapshot.projects.find((p) => p.id === task?.projectId);
      const flow = readFlow(home);
      if (
        process.argv[2] === "--demo" ||
        !flow.connected ||
        !flow.details ||
        !flow.orders.some((o) => o.project === project?.flowKey && o.status)
      )
        throw Error("请在正式桌面版中关联在线的后台项目，刷新后重试");
    }
    const flowKey = params.data?.flowKey;
    // A concurrent writer also changes revision, so mutate refuses a stale check.
    if (
      params.kind === "project" &&
      typeof flowKey === "string" &&
      flowKey.trim() &&
      store
        .snapshot()
        .projects.some(
          (p) => p.id !== params.data.id && p.flowKey === flowKey.trim(),
        )
    ) {
      throw new Error("后台项目已关联，请检查现有计划");
    }
    return store.mutate(params);
  } finally {
    store.close();
  }
}

process.umask(0o077);
try {
  const result = request(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify({ result }));
} catch (error) {
  // Do not send filesystem paths, SQL diagnostics or malformed input back to the UI.
  const message =
    error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message)
      ? error.message
      : "读取或保存失败，请检查本机数据";
  process.stdout.write(JSON.stringify({ error: message }));
}
