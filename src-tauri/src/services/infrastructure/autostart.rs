//! Login autostart, backed by the autostart plugin (Windows `Run`
//! registry key, macOS LaunchAgent, Linux XDG autostart). The registered command line carries `--tray` so login
//! launches start hidden in the system tray.

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use crate::error::{AppError, AppResult};

pub trait IAutostartService: Send + Sync {
    fn is_enabled(&self) -> AppResult<bool>;
    fn set_enabled(&self, enabled: bool) -> AppResult<()>;
}

#[derive(bon::Builder)]
pub struct TauriAutostartService {
    app: AppHandle,
}

impl IAutostartService for TauriAutostartService {
    fn is_enabled(&self) -> AppResult<bool> {
        self.app
            .autolaunch()
            .is_enabled()
            .map_err(|err| AppError::Message(err.to_string()))
    }

    fn set_enabled(&self, enabled: bool) -> AppResult<()> {
        let autolaunch = self.app.autolaunch();
        let result = if enabled {
            autolaunch.enable()
        } else {
            autolaunch.disable()
        };
        result.map_err(|err| AppError::Message(err.to_string()))
    }
}
