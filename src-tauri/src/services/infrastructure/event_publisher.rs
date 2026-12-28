//! App-wide events pushed to the frontend.

use tauri::{AppHandle, Emitter};

use crate::models::dto::{DockerEventDto, DockerStatusDto, KubeChangedDto};

pub trait IEventPublisher: Send + Sync {
    /// `docker://status`: the connection state changed.
    fn status(&self, status: &DockerStatusDto);
    /// `docker://event`: an engine resource changed.
    fn engine_event(&self, event: &DockerEventDto);
    /// `kubernetes://changed`: objects in the watched cluster changed.
    fn kube_changed(&self, changed: &KubeChangedDto);
}

#[derive(bon::Builder)]
pub struct TauriEventPublisher {
    app: AppHandle,
}

impl IEventPublisher for TauriEventPublisher {
    fn status(&self, status: &DockerStatusDto) {
        let _ = self.app.emit("docker://status", status);
    }

    fn engine_event(&self, event: &DockerEventDto) {
        let _ = self.app.emit("docker://event", event);
    }

    fn kube_changed(&self, changed: &KubeChangedDto) {
        let _ = self.app.emit("kubernetes://changed", changed);
    }
}
