//! Input and TTY resize channels for live Kubernetes Pod exec sessions,
//! keyed by the caller's stream id.

use std::collections::HashMap;
use std::sync::Mutex;

use tokio::sync::mpsc;

use crate::repositories::IKubeExecSessionRepository;

struct KubeExecHandle {
    token: u64,
    input: mpsc::UnboundedSender<Vec<u8>>,
    resize: mpsc::UnboundedSender<(u16, u16)>,
}

#[derive(Default, bon::Builder)]
pub struct InMemoryKubeExecSessionRepository {
    #[builder(skip)]
    sessions: Mutex<HashMap<String, KubeExecHandle>>,
}

impl IKubeExecSessionRepository for InMemoryKubeExecSessionRepository {
    fn insert(
        &self,
        stream_id: String,
        token: u64,
        input: mpsc::UnboundedSender<Vec<u8>>,
        resize: mpsc::UnboundedSender<(u16, u16)>,
    ) {
        self.sessions.lock().unwrap().insert(
            stream_id,
            KubeExecHandle {
                token,
                input,
                resize,
            },
        );
    }

    fn remove(&self, stream_id: &str, token: u64) {
        let mut sessions = self.sessions.lock().unwrap();
        if sessions
            .get(stream_id)
            .is_some_and(|handle| handle.token == token)
        {
            sessions.remove(stream_id);
        }
    }

    fn input(&self, stream_id: &str) -> Option<mpsc::UnboundedSender<Vec<u8>>> {
        self.sessions
            .lock()
            .unwrap()
            .get(stream_id)
            .map(|handle| handle.input.clone())
    }

    fn resize(&self, stream_id: &str) -> Option<mpsc::UnboundedSender<(u16, u16)>> {
        self.sessions
            .lock()
            .unwrap()
            .get(stream_id)
            .map(|handle| handle.resize.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_and_lookup_deliver_input_and_resize() {
        let repo = InMemoryKubeExecSessionRepository::builder().build();
        assert!(repo.input("missing").is_none());
        assert!(repo.resize("missing").is_none());

        let (input_tx, mut input_rx) = mpsc::unbounded_channel();
        let (resize_tx, mut resize_rx) = mpsc::unbounded_channel();
        repo.insert("s1".into(), 1, input_tx, resize_tx);

        repo.input("s1").unwrap().send(b"ls\n".to_vec()).unwrap();
        repo.resize("s1").unwrap().send((120, 40)).unwrap();

        assert_eq!(input_rx.try_recv().unwrap(), b"ls\n");
        assert_eq!(resize_rx.try_recv().unwrap(), (120, 40));
    }

    #[test]
    fn remove_deletes_matching_token_and_ignores_missing() {
        let repo = InMemoryKubeExecSessionRepository::default();
        let (input_tx, _input_rx) = mpsc::unbounded_channel();
        let (resize_tx, _resize_rx) = mpsc::unbounded_channel();
        repo.insert("s1".into(), 7, input_tx, resize_tx);

        repo.remove("missing", 7);
        repo.remove("s1", 7);

        assert!(repo.input("s1").is_none());
        assert!(repo.resize("s1").is_none());
    }

    #[test]
    fn remove_keeps_session_when_token_does_not_match() {
        let repo = InMemoryKubeExecSessionRepository::default();
        let (input_tx, _input_rx) = mpsc::unbounded_channel();
        let (resize_tx, _resize_rx) = mpsc::unbounded_channel();
        repo.insert("s1".into(), 2, input_tx, resize_tx);

        repo.remove("s1", 1);

        assert!(repo.input("s1").is_some());
        assert!(repo.resize("s1").is_some());
    }

    #[test]
    fn overwrite_replaces_channels_and_guards_against_stale_remove() {
        let repo = InMemoryKubeExecSessionRepository::default();
        let (old_in_tx, mut old_in_rx) = mpsc::unbounded_channel();
        let (old_rs_tx, mut old_rs_rx) = mpsc::unbounded_channel();
        repo.insert("s1".into(), 1, old_in_tx, old_rs_tx);

        let (new_in_tx, mut new_in_rx) = mpsc::unbounded_channel();
        let (new_rs_tx, mut new_rs_rx) = mpsc::unbounded_channel();
        repo.insert("s1".into(), 2, new_in_tx, new_rs_tx);

        // Previous senders were dropped on overwrite.
        assert!(matches!(
            old_in_rx.try_recv(),
            Err(mpsc::error::TryRecvError::Disconnected)
        ));
        assert!(matches!(
            old_rs_rx.try_recv(),
            Err(mpsc::error::TryRecvError::Disconnected)
        ));

        // Late cleanup from token 1 must not drop token 2's session.
        repo.remove("s1", 1);
        repo.input("s1").unwrap().send(b"pwd\n".to_vec()).unwrap();
        repo.resize("s1").unwrap().send((80, 24)).unwrap();
        assert_eq!(new_in_rx.try_recv().unwrap(), b"pwd\n");
        assert_eq!(new_rs_rx.try_recv().unwrap(), (80, 24));

        // Removing with the current token cleans up the entry.
        repo.remove("s1", 2);
        assert!(repo.input("s1").is_none());
        assert!(repo.resize("s1").is_none());
    }
}
