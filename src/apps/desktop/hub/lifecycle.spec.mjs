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
    expect(errors).toEqual([]);
  } finally {
    await page.close();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
