use tauri::State;

use crate::app::AppState;
use crate::error::AppResult;

#[tauri::command]
pub async fn set_close_to_tray(state: State<'_, AppState>, enabled: bool) -> AppResult<()> {
    state.tray.set_close_to_tray(enabled);
    Ok(())
}

#[tauri::command]
pub async fn set_autostart(state: State<'_, AppState>, enabled: bool) -> AppResult<()> {
    state.autostart.set_enabled(enabled)
}

#[tauri::command]
pub async fn autostart_enabled(state: State<'_, AppState>) -> AppResult<bool> {
    state.autostart.is_enabled()
}
