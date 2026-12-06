//! Image listing, pulls with layer progress, history, tagging and pruning.

use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;
use futures_util::StreamExt;

use crate::error::AppResult;
use crate::models::dto::{ImageItemDto, ImagePullProgressDto, LayerHistoryItemDto};
use crate::models::engine::{ContainerQuery, PullProgress};
use crate::repositories::IStreamRegistry;
use crate::services::infrastructure::IEventSink;
use crate::services::session::IEngineSession;

#[async_trait]
pub trait IImageService: Send + Sync {
    async fn list(&self) -> AppResult<Vec<ImageItemDto>>;
    /// Spawn a pull that reports per-layer progress into `sink` until
    /// completion, failure, or [`IImageService::cancel_pull`].
    async fn pull(
        &self,
        image: String,
        sink: Arc<dyn IEventSink<ImagePullProgressDto>>,
    ) -> AppResult<()>;
    fn cancel_pull(&self, image: &str);
    async fn history(&self, image: &str) -> AppResult<Vec<LayerHistoryItemDto>>;
    async fn inspect(&self, image: &str) -> AppResult<serde_json::Value>;
    async fn tag(&self, id: &str, repo: &str, tag: &str) -> AppResult<()>;
    async fn remove(&self, id: &str, force: bool) -> AppResult<()>;
    /// Removes every image no container (running or stopped) references by
    /// ID; returns how many were deleted. The UI counts "unused" the same
    /// way, so this must not delegate to the engine's prune endpoint: with
    /// the containerd image store it also keeps images whose `repo:tag` is
    /// named in a container's config (e.g. `repo:tag@sha256:<old digest>`),
    /// even when that tag now points at a different, unused image.
    async fn prune_unused(&self) -> AppResult<usize>;
}

#[derive(bon::Builder)]
pub struct ImageService {
    session: Arc<dyn IEngineSession>,
    streams: Arc<dyn IStreamRegistry>,
}

/// `None` for the empty keep-alive messages some registries send.
fn progress_of(progress: PullProgress) -> Option<ImagePullProgressDto> {
    if progress.id.is_empty() && progress.status.is_empty() {
        return None;
    }
    let percent = if progress.total > 0 {
        (progress.current as f64 / progress.total as f64) * 100.0
    } else {
        0.0
    };
    Some(ImagePullProgressDto {
        id: progress.id,
        status: progress.status,
        current_bytes: progress.current,
        total_bytes: progress.total,
        percent,
    })
}

#[async_trait]
impl IImageService for ImageService {
    async fn list(&self) -> AppResult<Vec<ImageItemDto>> {
        self.session.engine().await?.images().list().await
    }

    async fn pull(
        &self,
        image: String,
        sink: Arc<dyn IEventSink<ImagePullProgressDto>>,
    ) -> AppResult<()> {
        let engine = self.session.engine().await?;
        let mut cancelled = self.streams.register_pull(image.clone());
        let streams = self.streams.clone();

        tokio::spawn(async move {
            let mut stream = engine.images().pull(&image);
            loop {
                tokio::select! {
                    _ = &mut cancelled => break,
                    item = stream.next() => match item {
                        Some(Ok(progress)) => {
                            let Some(progress) = progress_of(progress) else {
                                continue;
                            };
                            if !sink.send(progress) {
                                break;
                            }
                        }
                        Some(Err(_)) | None => break,
                    },
                }
            }
            streams.finish_pull(&image);
        });
        Ok(())
    }

    fn cancel_pull(&self, image: &str) {
        self.streams.cancel_pull(image);
    }

    async fn history(&self, image: &str) -> AppResult<Vec<LayerHistoryItemDto>> {
        self.session.engine().await?.images().history(image).await
    }

    /// Raw image inspect JSON (config, digests, platform).
    async fn inspect(&self, image: &str) -> AppResult<serde_json::Value> {
        self.session.engine().await?.images().inspect(image).await
    }

    async fn tag(&self, id: &str, repo: &str, tag: &str) -> AppResult<()> {
        self.session
            .engine()
            .await?
            .images()
            .tag(id, repo, tag)
            .await
    }

    async fn remove(&self, id: &str, force: bool) -> AppResult<()> {
        self.session
            .engine()
            .await?
            .images()
            .remove(id, force)
            .await
    }

    async fn prune_unused(&self) -> AppResult<usize> {
        let engine = self.session.engine().await?;
        let query = ContainerQuery::builder().all(true).build();
        let used: HashSet<String> = engine
            .containers()
            .list(&query)
            .await?
            .into_iter()
            .map(|ctr| ctr.image_id)
            .collect();
        let mut removed = 0;
        for image in engine.images().list().await? {
            if used.contains(&image.id) {
                continue;
            }
            engine.images().remove(&image.id, true).await?;
            removed += 1;
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::error::AppError;
    use crate::models::engine::ContainerRecord;
    use crate::repositories::memory::InMemoryStreamRegistry;
    use crate::services::testing::{FakeEngine, FakeSession};

    #[test]
    fn progress_skips_empty_and_computes_percent() {
        assert!(progress_of(PullProgress::default()).is_none());
        let dto = progress_of(PullProgress {
            id: "layer".into(),
            status: "Downloading".into(),
            current: 25,
            total: 100,
        })
        .unwrap();
        assert_eq!(dto.percent, 25.0);
    }

    fn image(id: &str, repo_tags: &[&str]) -> ImageItemDto {
        ImageItemDto {
            id: id.into(),
            repo_tags: repo_tags.iter().map(|tag| tag.to_string()).collect(),
            size: 100,
            created: 0,
        }
    }

    fn service(engine: FakeEngine) -> ImageService {
        ImageService::builder()
            .session(Arc::new(FakeSession::connected(engine)))
            .streams(Arc::new(InMemoryStreamRegistry::default()))
            .build()
    }

    #[tokio::test]
    async fn prune_removes_unused_images_even_when_a_container_names_their_tag() {
        // A stopped container holds the old digest, but its config still
        // names `app:latest`, which now points at a different image. The
        // engine's prune endpoint keeps that tagged image; prune_unused
        // must remove it because no container references it by ID.
        let removed = Arc::new(Mutex::new(Vec::new()));
        let engine = FakeEngine {
            containers: vec![ContainerRecord {
                image: "app:latest@sha256:old".into(),
                image_id: "sha256:old".into(),
                state: "exited".into(),
                ..Default::default()
            }],
            images: vec![
                image("sha256:old", &[]),
                image("sha256:new", &["app:latest"]),
            ],
            removed_images: removed.clone(),
            ..Default::default()
        };

        assert_eq!(service(engine).prune_unused().await.unwrap(), 1);
        assert_eq!(
            removed.lock().unwrap().clone(),
            vec!["sha256:new".to_string()]
        );
    }

    #[tokio::test]
    async fn prune_keeps_images_of_running_containers() {
        let removed = Arc::new(Mutex::new(Vec::new()));
        let engine = FakeEngine {
            containers: vec![ContainerRecord {
                image_id: "sha256:live".into(),
                state: "running".into(),
                ..Default::default()
            }],
            images: vec![image("sha256:live", &["app:latest"])],
            removed_images: removed.clone(),
            ..Default::default()
        };

        assert_eq!(service(engine).prune_unused().await.unwrap(), 0);
        assert!(removed.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn prune_requires_a_connection() {
        let service = ImageService::builder()
            .session(Arc::new(FakeSession::disconnected()))
            .streams(Arc::new(InMemoryStreamRegistry::default()))
            .build();
        assert!(matches!(
            service.prune_unused().await,
            Err(AppError::NotConnected)
        ));
    }
}
