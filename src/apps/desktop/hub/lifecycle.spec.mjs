import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHub } from "./server.mjs";

// Run after hub:build. Use a fresh planning database and no AgentTalk connection.
test.use({
  viewport: { width: 1440, height: 950 },
  launchOptions: {
    executablePath:
      process.env.CHROME_PATH ||
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  },
});

test("本机项目从需求拆分到返修、复测、验收与刷新", async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), "hub-lifecycle-"));
  const server = createHub({ file: join(dir, "test.sqlite"), home: null });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("response", (res) => {
    if (res.status() >= 400) errors.push(res.status() + " " + res.url());
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === origin)
        return route.continue();
      errors.push("非本机请求");
      return route.abort();
    });
    await page.goto(origin);
    const main = page.getByRole("main");
    const drawer = page.getByRole("dialog");
    const button = (scope, name) =>
      scope.getByRole("button", { name, exact: true });
    const navigate = (name) =>
      button(page.getByRole("navigation"), name).click();
    const field = (name) => drawer.locator('[name="' + name + '"]');
    async function create(name, fields, choices = {}) {
      await button(main, name).click();
      await expect(drawer).toHaveAccessibleName(name);
      for (const [key, value] of Object.entries(fields))
        await field(key).fill(value);
      for (const [key, label] of Object.entries(choices))
        await field(key).selectOption({ label });
      await button(drawer, name).click();
      await expect(drawer).toHaveCount(0);
    }
    const title = "隔离回归工单";
    await create("新建项目", {
      name: "隔离回归项目",
      owner: "项目负责人甲",
      goal: "验证本机工单",
      plan: "先实现再核验",
      scope: "仅测试夹具",
    });
    await navigate("人员分配");
    for (const [name, role] of [
      ["成员甲", "开发"],
      ["成员乙", "审核"],
      ["成员丙", "测试"],
    ]) {
      await create("添加成员", { name, role });
      await expect(main.getByRole("heading", { name })).toBeVisible();
    }
    await navigate("需求");
    await create("新建需求", {
      title: "刷新保留",
      description: "保存后重新打开",
      criteria: "完整显示两轮记录",
    });
    await navigate(/^工单\s*\d*$/);
    await create(
      "新建工单",
      { title, description: "验证本机版本", scope: "临时数据" },
      {
        requirementId: "刷新保留",
        owner: "成员甲",
        reviewer: "成员乙",
        tester: "成员丙",
        priority: "P1",
      },
    );
    await button(main, title).click();
    await expect(drawer.getByText("待开发", { exact: true })).toBeVisible();
    for (const name of ["成员甲", "成员乙", "成员丙", "完整显示两轮记录"])
      await expect(drawer.getByText(name, { exact: true })).toBeVisible();

    async function move(action, stage, note, progress) {
      await drawer.getByLabel("本次操作").selectOption({ label: action });
      if (progress !== undefined)
        await field("progress").fill(String(progress));
      await field("note").fill(note);
      await button(drawer, "登记结果").click();
      await expect(drawer.getByText(note, { exact: true })).toBeVisible();
      await expect(drawer.getByText(stage, { exact: true })).toBeVisible();
    }
    await move("开始开发", "开发中", "建立夹具", 10);
    await move("更新进度", "开发中", "完成首版", 68);
    await expect(drawer.getByText(/开发进度 68%/)).toBeVisible();
    await move("提交审核", "待审核", "首轮交付");
    const reason = "时间轴缺少记录，补齐后复测";
    await move("退回返修", "开发中", reason, 0);
    await expect(drawer.getByText(/本地计划.*第 2 轮/)).toBeVisible();
    await move("提交审核", "待审核", "完成返修");
    await move("审核通过", "待测试", "两轮记录一致");
    await move("测试通过", "待验收", "复测通过");
    await move("验收通过", "已完成", "本机验收记录");
    await page.reload();
    await navigate("测试验收");
    await button(main, title).click();
    await expect(drawer.getByText("已完成", { exact: true })).toBeVisible();
    await expect(drawer.getByText(reason, { exact: true })).toBeVisible();
    await expect(
      drawer.getByText("本机验收记录", { exact: true }),
    ).toBeVisible();
    await expect(drawer.getByText(/本地计划.*第 2 轮/)).toBeVisible();
    await expect(button(drawer, "登记结果")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await navigate("需求");
    for (const cancel of [true, false]) {
      await button(main, "拆分工单").click();
      await button(drawer, "按行批量拆分").click();
      await drawer.getByLabel(/工单标题/).fill(" Login  \r\n\nLogin\n login\n");
      await expect(drawer.getByText("预览 · 2 / 20")).toBeVisible();
      if (cancel) {
        await button(drawer, "取消").click();
        await expect(button(main, "Login")).toHaveCount(0);
        continue;
      }
      await field("description").fill("验收拆分结果");
      await field("scope").fill("仅临时测试库");
      for (const [key, label] of Object.entries({
        owner: "成员甲",
        reviewer: "成员乙",
        tester: "成员丙",
      }))
        await field(key).selectOption({ label });
      await button(drawer, "创建 2 张工单").click();
    }
    await expect(button(main, "Login")).toHaveCount(1);
    await expect(button(main, "login")).toHaveCount(1);
    await navigate("需求");
    await expect(button(main, "Login")).toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("独立申请获批前不算签收，打开的工单继续显示后台进度", async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), "hub-approval-"));
  const server = createHub({ file: join(dir, "test.sqlite"), home: null });
  const project = "示例·abc123",
    id = "00000000-0000-0000-0000-000000000001";
  const task = {
    id,
    title: "演示开发工单",
    priority: "P2",
    projectId: "p",
    requirementId: "r",
    status: "待开发",
    progress: 0,
    round: 1,
    owner: "a",
    reviewer: "b",
    tester: "c",
  };
  const state = {
    revision: 1,
    canRequest: true,
    projects: [{ id: "p", name: "示例项目", flowKey: project }],
    members: [],
    requirements: [{ id: "r", projectId: "p", title: "示例需求" }],
    tasks: [task],
    events: [],
    flow: {
      connected: true,
      details: true,
      leaders: [],
      queue: [],
      orders: [],
    },
  };
  const job = "H" + id.replaceAll("-", "");
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/state") return route.fulfill({ json: state });
      if (url.pathname === "/api/change") {
        const change = route.request().postDataJSON();
        expect(change).toEqual({
          kind: "dispatch",
          revision: 1,
          data: {
            id,
            developer: "cursor",
            peer: "grok",
            confirmed: true,
            brief: "仅公开说明",
            language: "TS",
          },
        });
        task.dispatch = { ...change.data, job };
        state.revision++;
        return route.fulfill({ json: state });
      }
      return route.continue();
    });
    await page.goto(origin);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: /^工单/ })
      .click();
    await page.getByRole("button", { name: task.title, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "分派智能体" }).click();
    await dialog.locator('[name="developer"]').selectOption("cursor");
    await expect(
      dialog.locator('[name="peer"] option[value="cursor"]'),
    ).toHaveCount(0);
    await dialog.locator('[name="peer"]').selectOption("grok");
    await dialog.locator('[name="brief"]').fill("仅公开说明");
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "提交派工申请" }).click();
    await expect(
      dialog.getByText("待主管审批", { exact: true }).first(),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "登记结果" })).toHaveCount(
      0,
    );
    const dev = {
      id: 1,
      project,
      job: job + "D",
      client: "cursor",
      baseline: "b".repeat(40),
      stage: "执行中",
      status: "running",
      events: [{ action: "已签收 · #123", at: "2026-01-01", actor: "cursor" }],
      children: 0,
      round: 1,
    };
    state.flow.orders.push(dev);
    await expect(dialog.getByText("开发 · 已签收 · #123")).toBeVisible({
      timeout: 8000,
    });
    Object.assign(dev, { status: "accepted", stage: "已完成" });
    state.flow.orders.push({
      ...dev,
      id: 2,
      job: job + "R",
      client: "grok",
      inspects: dev.job,
      inspectedRound: 1,
    });
    await expect(dialog.getByText(/两单均已验收/)).toBeVisible({
      timeout: 8000,
    });
  } finally {
    await page.close();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
