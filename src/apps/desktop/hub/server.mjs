import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openStore } from "./store.mjs";
import { readFlow } from "./flow.mjs";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
export function createHub({ file, home }) {
  const store = openStore(file);
  let cache,
    stamp = 0;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    );
    function reply(status, body) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(body));
    }
    const host = "127.0.0.1:" + server.address().port;
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== "http://" + host)
    )
      return reply(403, { error: "仅允许本机同源访问" });
    const path = req.url.split("?")[0];
    try {
      if (path === "/api/state" && req.method === "GET") {
        if (!cache || Date.now() - stamp > 2000) {
          cache = readFlow(home);
          stamp = Date.now();
        }
        return reply(200, { ...store.snapshot(), flow: cache });
      }
      if (path === "/api/change" && req.method === "POST") {
        if (
          req.headers.origin !== "http://" + host ||
          req.headers["content-type"] !== "application/json" ||
          req.headers["x-agent-hub"] !== "1"
        )
          return reply(403, { error: "请求来源不正确" });
        let raw = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 100000) return reply(413, { error: "记录过长" });
        }
        try {
          const command = JSON.parse(raw);
          if (command?.kind === "dispatch")
            return reply(403, { error: "请在桌面版提交派工申请" });
          const flowKey = command?.data?.flowKey;
          if (
            command?.kind === "project" &&
            typeof flowKey === "string" &&
            flowKey.trim() &&
            store
              .snapshot()
              .projects.some(
                (p) => p.id !== command.data.id && p.flowKey === flowKey.trim(),
              )
          )
            return reply(400, { error: "后台项目已关联，请检查现有计划" });
          return reply(200, store.mutate(command));
        } catch (error) {
          return reply(400, {
            error:
              error.code || error instanceof SyntaxError
                ? "请核对表单或刷新后重试"
                : error.message,
          });
        }
      }
      if (path === "/health" && req.method === "GET")
        return reply(200, { service: "Agent Hub" });
      const name = path === "/" ? "hub.html" : path.slice(1);
      if (
        req.method !== "GET" ||
        !(name === "hub.html" || /^assets\/[\w.-]+$/.test(name)) ||
        !types[extname(name)]
      )
        return reply(404, { error: "资源不存在" });
      const bytes = readFileSync(join(root, name));
      res.writeHead(200, { "Content-Type": types[extname(name)] });
      res.end(bytes);
    } catch {
      reply(500, { error: "读取失败，请检查本地数据和构建文件" });
    }
  });
  server.once("close", () => store.close());
  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.umask(0o077);
  const dir =
    process.env.AGENT_HUB_DATA ||
    join(homedir(), "Library/Application Support/Agent Hub");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const port = Number(process.env.AGENT_HUB_PORT || 17836);
  createHub({
    file: join(dir, "projects.sqlite"),
    home: process.env.AGENT_HUB_OFFLINE === "1" ? null : homedir(),
  }).listen(port, "127.0.0.1", () =>
    console.log(`Agent Hub http://127.0.0.1:${port}/`),
  );
}
