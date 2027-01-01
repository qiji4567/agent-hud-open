#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod hub;

fn main() {
    agent_hud_host::run_with_context(
        tauri::generate_context!(),
        Some(std::sync::Arc::new(hub::Hub::default())),
    );
}
