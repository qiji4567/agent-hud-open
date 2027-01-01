# Agent Hub 使用指南

Agent Hub 基于 Agent HUD 的桌面应用与组件库开发，保留原版入口和许可。在桌面应用左侧的「概览」和「通用」之间选择「项目管理」。工作台、项目、需求、工单、人员分配、测试验收和智能体调度均在原窗口内打开。

## 桌面应用

同一台 Mac 只允许一个正式 HUD 实例持有采集锁。切换版本时先退出正在运行的 Agent HUD，再打开 Agent Hub。保留旧版即可随时切回。使用 `--demo` 启动时，HUD 使用演示数据，项目计划写入独立的 `demo.sqlite`，调度页仍只读本机 AgentTalk 记录。

桌面应用通过原生接口调用随包附带的 Node，无需另启 HTTP 服务。从源码构建请按[仓库构建说明](build-from-source.zh-CN.md)准备依赖，使用本机架构的 Node 24 或更新版本。打包脚本会复制 Node 可执行文件及其许可证，非标准安装时用 `NODE_LICENSE_PATH` 指向对应版本的许可证文件。

## 可选的网页开发预览

在仓库根目录执行以下命令。开发环境为 macOS、Node.js 26 和 pnpm 11。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm hub:build
pnpm hub
```

打开 [Agent Hub](http://127.0.0.1:17836/)。按 Ctrl+C 关闭服务。

## 建立第一个项目

1. 在「项目」新建计划，填写负责人、目标、实施方案、改动范围和截止日期。已有 AgentTalk 工单的项目可以从后台项目建立计划。
2. 在「人员分配」登记成员和职责。为每项「需求」写清优先级、描述和验收标准。
3. 在「工单」选择需求，列出交付范围和任务说明。分别指定开发、审核和测试成员，三人须不同。用列表或看板按项目、状态、来源查找工作。
4. 打开工单，开始开发并记录进度。提交后依次登记审核、测试、验收依据。退回时写清问题和复测要求。退回三次后冻结，保留历史供负责人处理。
5. 在「测试验收」查看交付与返修记录。开发进度和最终验收分开计算。编辑时遇到版本冲突，请关闭表单并刷新，核对其他窗口的修改后再提交。

## 数据边界

计划数据保存在本机 `~/Library/Application Support/Agent Hub/projects.sqlite`。退出服务后再备份整个目录。多人共用机器时请注意，回环服务可由本机进程访问。仅在可信的本机账号中使用。

本地分配用于制定计划和记录进度，不会调用模型、发出真实工单或代替他人签收。AgentTalk 的实际派工、审核与测试继续在原项目按授权执行。应用只读展示后台看板和可用的事件明细，成员标识经过简化。没有后台时仍可管理本地项目。后台数据不是完整历史归档。相邻续领耗时只按同批、同组、首轮可对应的交回和派单事件计算。开工还需要实际开始事件。

页面在前台时约每 10 秒刷新一次，打开编辑框时暂停。可设置 `AGENT_HUB_OFFLINE=1` 关闭后台读取，用 `AGENT_HUB_DATA` 指定独立的数据目录，用 `AGENT_HUB_PORT` 指定命令行服务端口。

## 验证

```sh
pnpm typecheck
pnpm hub:test
pnpm hub:build
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pnpm exec playwright test src/apps/desktop/hub/lifecycle.spec.mjs --workers=1
```

生命周期测试使用临时数据库和独立回环端口，不连接实际调度库。
