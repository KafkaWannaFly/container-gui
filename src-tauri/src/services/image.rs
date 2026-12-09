//! Image listing, pulls with layer progress, history, tagging and pruning.

use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;
use futures_util::StreamExt;

use crate::error::AppResult;
use crate::models::dto::{
    ImageItemDto, ImagePullProgressDto, LayerHistoryItemDto, PruneImagesResultDto,
};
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
    /// Removes every image no container (running or stopped) references;
    /// returns how many were deleted plus per-image failures. An image is
    /// kept when a container references it by ID, by a digest named in the
    /// container's image reference, or — under the containerd image store,
    /// where those digests can differ from the listed ID — by repo digest
    /// or plain tag. The UI counts "unused" the same way, so this must not
    /// delegate to the engine's prune endpoint: with the containerd image
    /// store it also keeps images whose `repo:tag` is named in a container's
    /// config (e.g. `repo:tag@sha256:<old digest>`), even when that tag now
    /// points at a different, unused image. A failed removal never aborts
    /// the pass; earlier removals stand and are reported.
    async fn prune_unused(&self) -> AppResult<PruneImagesResultDto>;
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

    async fn prune_unused(&self) -> AppResult<PruneImagesResultDto> {
        let engine = self.session.engine().await?;
        let query = ContainerQuery::builder().all(true).build();
        let mut used_ids: HashSet<String> = HashSet::new();
        let mut used_tags: HashSet<String> = HashSet::new();
        for container in engine.containers().list(&query).await? {
            used_ids.insert(container.image_id);
            match container.image.rsplit_once('@') {
                // A digest in the reference is authoritative: it names the
                // exact image even when the tag has moved on.
                Some((_, digest)) => {
                    used_ids.insert(digest.to_string());
                }
                // No digest: a plain tag (containerd store) keeps the image
                // it currently points at; an ID-shaped reference is an ID.
                None if container.image.starts_with("sha256:") => {
                    used_ids.insert(container.image);
                }
                None => {
                    used_tags.insert(container.image);
                }
            }
        }
        let mut removed = 0;
        let mut errors = Vec::new();
        for image in engine.images().list().await? {
            let in_use = used_ids.contains(&image.id)
                || image.repo_digests.iter().any(|repo_digest| {
                    // Repo digests are `repo@sha256:…`; the used set holds
                    // bare digests from container references.
                    repo_digest
                        .rsplit_once('@')
                        .is_some_and(|(_, digest)| used_ids.contains(digest))
                })
                || image.repo_tags.iter().any(|tag| used_tags.contains(tag));
            if in_use {
                continue;
            }
            // Tolerate per-image failures: one locked image must not abort
            // the pass nor hide what was already removed.
            match engine.images().remove(&image.id, true).await {
                Ok(()) => removed += 1,
                Err(err) => {
                    log::warn!("prune: removing {} failed: {err}", image.id);
                    errors.push(format!("{}: {err}", image.id));
                }
            }
        }
        Ok(PruneImagesResultDto { removed, errors })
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
            repo_digests: Vec::new(),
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

        assert_eq!(service(engine).prune_unused().await.unwrap().removed, 1);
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

        assert_eq!(service(engine).prune_unused().await.unwrap().removed, 0);
        assert!(removed.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn prune_keeps_tag_referenced_image_when_ids_diverge() {
        // containerd image store: the container's ImageID is the config
        // digest while `docker images` lists the manifest digest. The plain
        // tag in the container's config is the only reliable link.
        let removed = Arc::new(Mutex::new(Vec::new()));
        let engine = FakeEngine {
            containers: vec![ContainerRecord {
                image: "app:latest".into(),
                image_id: "sha256:config-digest".into(),
                state: "exited".into(),
                ..Default::default()
            }],
            images: vec![image("sha256:manifest-digest", &["app:latest"])],
            removed_images: removed.clone(),
            ..Default::default()
        };

        assert_eq!(service(engine).prune_unused().await.unwrap().removed, 0);
        assert!(removed.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn prune_keeps_image_named_by_repo_digest() {
        let removed = Arc::new(Mutex::new(Vec::new()));
        let mut referenced = image("sha256:config-digest", &[]);
        referenced.repo_digests = vec!["app@sha256:manifest-digest".into()];
        let engine = FakeEngine {
            containers: vec![ContainerRecord {
                image: "app@sha256:manifest-digest".into(),
                image_id: "sha256:something-else".into(),
                state: "exited".into(),
                ..Default::default()
            }],
            images: vec![referenced],
            removed_images: removed.clone(),
            ..Default::default()
        };

        assert_eq!(service(engine).prune_unused().await.unwrap().removed, 0);
        assert!(removed.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn prune_tolerates_partial_failure_and_reports_it() {
        let removed = Arc::new(Mutex::new(Vec::new()));
        let engine = FakeEngine {
            images: vec![image("sha256:locked", &[]), image("sha256:free", &[])],
            removed_images: removed.clone(),
            fail_remove: ["sha256:locked".to_string()].into_iter().collect(),
            ..Default::default()
        };

        let result = service(engine).prune_unused().await.unwrap();
        assert_eq!(result.removed, 1);
        assert_eq!(result.errors.len(), 1);
        assert!(result.errors[0].contains("sha256:locked"));
        // The pass continued past the failure.
        assert_eq!(
            removed.lock().unwrap().clone(),
            vec!["sha256:free".to_string()]
        );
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
