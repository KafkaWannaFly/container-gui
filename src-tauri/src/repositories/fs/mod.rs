//! File-system repositories.

pub mod docker_contexts;
pub mod kubeconfig;

pub use docker_contexts::FsDockerContextRepository;
pub use kubeconfig::FsKubeconfigRepository;
