//! System tray icon and the close-to-tray window behavior.
//!
//! Hiding to the tray also suspends the WebView2 so no frontend code (React
//! Query polls, timers) runs while hidden; the Rust workers keep going. Showing
//! from the tray resumes it.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewWindow};
#[cfg(windows)]
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
#[cfg(windows)]
use windows_core::Interface;

pub trait ITrayService: Send + Sync {
    /// Create the tray icon. Called once by bootstrap.
    fn install(&self) -> tauri::Result<()>;
    /// Whether closing the main window hides it to the tray instead of exiting.
    fn close_to_tray(&self) -> bool;
    fn set_close_to_tray(&self, enabled: bool);
    /// Hide the main window and suspend its webview.
    fn hide_to_tray(&self);
}

#[derive(bon::Builder)]
pub struct TauriTrayService {
    app: AppHandle,
    // The frontend pushes the stored preference on startup; until then keep
    // the app alive in the tray rather than losing it on an early close.
    #[builder(skip = AtomicBool::new(true))]
    close_to_tray: AtomicBool,
}

impl ITrayService for TauriTrayService {
    fn install(&self) -> tauri::Result<()> {
        let app = &self.app;
        let show = MenuItem::with_id(app, "show", "Show Container GUI", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&show, &quit])?;
        let mut builder = TrayIconBuilder::with_id("main")
            .tooltip("Container GUI")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id.as_ref() {
                "show" => show_from_tray(app),
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    show_from_tray(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        builder.build(app)?;
        Ok(())
    }

    fn close_to_tray(&self) -> bool {
        self.close_to_tray.load(Ordering::Relaxed)
    }

    fn set_close_to_tray(&self, enabled: bool) {
        self.close_to_tray.store(enabled, Ordering::Relaxed);
    }

    fn hide_to_tray(&self) {
        hide_to_tray(&self.app);
    }
}

/// Hide the main window and stop its webview from running frontend code.
pub fn hide_to_tray(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
        set_webview_suspended(&window, true);
    }
}

/// Hide at launch (autostart into tray) without suspending mid-navigation:
/// the initial page load must finish first, then `suspend_if_hidden` suspends.
pub fn hide_at_startup(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
        set_webview_visible(&window, false);
    }
}

/// After a (re)load that finished while hidden, suspend the webview; the
/// earlier suspend attempt during navigation may have been refused.
pub fn suspend_if_hidden(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main")
        && !window.is_visible().unwrap_or(true)
    {
        set_webview_suspended(&window, true);
    }
}

/// Resume the webview and bring the main window back to the front.
pub fn show_from_tray(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        set_webview_suspended(&window, false);
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Un-freeze the webview without touching window visibility. Used when the
/// window is restored by some path other than the tray (taskbar, alt-tab).
pub fn resume_webview(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        set_webview_suspended(&window, false);
    }
}

/// Suspend/resume the WebView2 so hidden-in-tray costs no frontend CPU. On
/// other platforms hiding the window is enough (no suspend API exposed).
#[cfg(windows)]
fn set_webview_suspended(window: &WebviewWindow, suspended: bool) {
    set_webview_visible(window, !suspended);
    let _ = window.with_webview(move |platform| {
        let controller = platform.controller();
        unsafe {
            if let Ok(core) = controller.CoreWebView2()
                && let Ok(core3) = core.cast::<ICoreWebView2_3>()
            {
                if suspended {
                    let handler =
                        webview2_com::TrySuspendCompletedHandler::create(Box::new(|hr, _| {
                            if hr.is_err() {
                                log::warn!("webview suspend refused: {hr:?}");
                            }
                            Ok(())
                        }));
                    let _ = core3.TrySuspend(&handler);
                } else {
                    let _ = core3.Resume();
                }
            }
        }
    });
}

#[cfg(not(windows))]
fn set_webview_suspended(_window: &WebviewWindow, _suspended: bool) {}

/// IsVisible=false flips document.visibilityState to hidden, which pauses
/// React Query intervals even when a full suspend is refused.
#[cfg(windows)]
fn set_webview_visible(window: &WebviewWindow, visible: bool) {
    let _ = window.with_webview(move |platform| {
        let controller = platform.controller();
        unsafe {
            let _ = controller.SetIsVisible(visible);
        }
    });
}

#[cfg(not(windows))]
fn set_webview_visible(_window: &WebviewWindow, _visible: bool) {}
