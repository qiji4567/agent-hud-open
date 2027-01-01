use agent_hud_host::extension::{HostContext, ProductExtension};
use serde_json::{json, Value};
use std::{
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    sync::OnceLock,
};
use tauri::Manager;

#[derive(Default)]
pub struct Hub {
    resources: OnceLock<PathBuf>,
}

impl ProductExtension for Hub {
    fn setup_native(&self, app: &tauri::AppHandle) -> Result<(), String> {
        let directory = app
            .path()
            .resource_dir()
            .map_err(|_| "找不到应用资源目录")?;
        self.resources
            .set(directory.join("hub"))
            .map_err(|_| "项目管理已初始化".into())
    }

    fn start(&self, _: HostContext) -> Result<(), String> {
        Ok(())
    }

    fn stop(&self) {}

    fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        if !matches!(method, "hub.state" | "hub.change") || !params.is_object() {
            return Err("不支持的项目管理请求".into());
        }
        let input = serde_json::to_vec(&json!({ "method": method, "params": params }))
            .map_err(|_| "项目管理请求格式错误")?;
        if input.len() > 400_000 {
            return Err("记录过长".into());
        }
        let dir = self.resources.get().ok_or("项目管理尚未初始化")?;
        let node = format!("node{}", std::env::consts::EXE_SUFFIX);
        let mut command = Command::new(dir.join(node));
        command.arg(dir.join("native.mjs")).env_clear();
        if let Some(home) = std::env::home_dir() {
            command.env("HOME", home);
        }
        // Match host::demo::wanted. Neither the UI nor a saved plan chooses the database.
        if std::env::args().any(|arg| arg == "--demo" || arg == "--demo-script") {
            command.arg("--demo");
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "无法启动项目管理，请检查应用资源")?;
        let sent = child
            .stdin
            .take()
            .is_some_and(|mut stdin| stdin.write_all(&input).is_ok());
        let output = child
            .wait_with_output()
            .map_err(|_| "读取项目管理结果失败")?;
        if !sent || !output.status.success() {
            return Err("项目管理运行失败，请检查应用资源".into());
        }
        let mut reply: Value =
            serde_json::from_slice(&output.stdout).map_err(|_| "无法解析项目管理结果")?;
        if let Some(error) = reply["error"].as_str() {
            return Err(error.into());
        }
        reply
            .get_mut("result")
            .map(Value::take)
            .ok_or_else(|| "缺少项目管理结果".into())
    }
}
