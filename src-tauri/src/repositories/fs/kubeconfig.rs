//! kubeconfig documents and minikube profiles read from disk: the Windows
//! user's `~/.kube/config` (or `KUBECONFIG`), and each WSL distro's files
//! through the `\\wsl.localhost` share. Parsing is the kube crate's job;
//! this repository only locates and reads the files.

use std::path::{Path, PathBuf};

use kube::config::Kubeconfig;

use crate::repositories::IKubeconfigRepository;

#[derive(bon::Builder)]
pub struct FsKubeconfigRepository {
    /// The Windows home directory; `None` when unknown.
    home: Option<PathBuf>,
    /// Root of the WSL file share; `None` means `\\wsl.localhost`.
    wsl_root: Option<PathBuf>,
}

/// The current user's home directory.
pub fn default_home() -> Option<PathBuf> {
    #[cfg(windows)]
    let home = std::env::var_os("USERPROFILE");
    #[cfg(not(windows))]
    let home = std::env::var_os("HOME");
    home.map(PathBuf::from)
}

impl FsKubeconfigRepository {
    fn wsl_root(&self) -> PathBuf {
        self.wsl_root
            .clone()
            .unwrap_or_else(|| PathBuf::from(r"\\wsl.localhost"))
    }

    /// Home directories inside a distro: `/home/*` plus `/root`.
    fn wsl_homes(&self, distro: &str) -> Vec<PathBuf> {
        let base = self.wsl_root().join(distro);
        let mut homes = Vec::new();
        if let Ok(entries) = std::fs::read_dir(base.join("home")) {
            homes.extend(
                entries
                    .flatten()
                    .map(|entry| entry.path())
                    .filter(|path| path.is_dir()),
            );
        }
        homes.push(base.join("root"));
        homes
    }

    fn read_kubeconfig(home: &Path) -> Option<Kubeconfig> {
        Kubeconfig::read_from(home.join(".kube").join("config")).ok()
    }

    /// minikube names each profile's directory after the profile.
    fn profiles_in(home: &Path) -> Vec<String> {
        let dir = home.join(".minikube").join("profiles");
        let Ok(entries) = std::fs::read_dir(dir) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter(|entry| entry.path().is_dir())
            .filter_map(|entry| entry.file_name().into_string().ok())
            .collect()
    }
}

impl IKubeconfigRepository for FsKubeconfigRepository {
    fn windows(&self) -> Option<Kubeconfig> {
        match &self.home {
            Some(home) => Self::read_kubeconfig(home),
            // Kubeconfig::read honors KUBECONFIG and falls back to ~/.kube/config.
            None => Kubeconfig::read().ok(),
        }
    }

    fn wsl(&self, distro: &str) -> Option<Kubeconfig> {
        self.wsl_homes(distro)
            .iter()
            .find_map(|home| Self::read_kubeconfig(home))
    }

    fn minikube_profiles(&self, distro: Option<&str>) -> Vec<String> {
        let mut names: Vec<String> = match distro {
            None => self
                .home
                .as_deref()
                .map(Self::profiles_in)
                .unwrap_or_default(),
            Some(distro) => self
                .wsl_homes(distro)
                .iter()
                .flat_map(|home| Self::profiles_in(home))
                .collect(),
        };
        names.sort();
        names.dedup();
        names
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KUBECONFIG: &str = "apiVersion: v1\nkind: Config\nclusters:\n- name: c\n  cluster:\n    server: https://127.0.0.1:18443\ncontexts:\n- name: minikube\n  context:\n    cluster: c\ncurrent-context: minikube\n";

    fn temp_root(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("cgui-kubeconfig-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn reads_windows_kubeconfig_and_profiles() {
        let home = temp_root("win");
        std::fs::create_dir_all(home.join(".kube")).unwrap();
        std::fs::write(home.join(".kube").join("config"), KUBECONFIG).unwrap();
        std::fs::create_dir_all(home.join(".minikube").join("profiles").join("minikube")).unwrap();

        let repo = FsKubeconfigRepository::builder().home(home.clone()).build();
        let kubeconfig = repo.windows().expect("kubeconfig");
        assert_eq!(kubeconfig.contexts.len(), 1);
        assert_eq!(kubeconfig.contexts[0].name, "minikube");
        assert_eq!(repo.minikube_profiles(None), vec!["minikube".to_string()]);
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn reads_wsl_kubeconfig_through_the_share() {
        let root = temp_root("wsl");
        let home = root.join("Ubuntu-26.04").join("home").join("kafka");
        std::fs::create_dir_all(home.join(".kube")).unwrap();
        std::fs::write(home.join(".kube").join("config"), KUBECONFIG).unwrap();
        std::fs::create_dir_all(home.join(".minikube").join("profiles").join("minikube")).unwrap();

        let repo = FsKubeconfigRepository::builder()
            .wsl_root(root.clone())
            .build();
        assert!(repo.wsl("Ubuntu-26.04").is_some());
        assert!(repo.wsl("No-Such-Distro").is_none());
        assert_eq!(
            repo.minikube_profiles(Some("Ubuntu-26.04")),
            vec!["minikube".to_string()]
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn missing_files_yield_nothing() {
        let repo = FsKubeconfigRepository::builder()
            .home(temp_root("missing"))
            .wsl_root(temp_root("missing-wsl"))
            .build();
        assert!(repo.windows().is_none());
        assert!(repo.wsl("Ubuntu").is_none());
        assert!(repo.minikube_profiles(None).is_empty());
        assert!(repo.minikube_profiles(Some("Ubuntu")).is_empty());
    }

    /// Diagnostic against the real machine: `cargo test --lib real_wsl_share -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_wsl_share_reads_kubeconfig() {
        use crate::repositories::IWslDistroRepository;
        let repo = FsKubeconfigRepository::builder().build();
        let distros = crate::repositories::registry::RegistryWslDistroRepository::builder()
            .build()
            .list();
        println!("distros: {distros:?}");
        for distro in distros {
            println!(
                "{}: kubeconfig={} profiles={:?}",
                distro.name,
                repo.wsl(&distro.name).is_some(),
                repo.minikube_profiles(Some(&distro.name))
            );
        }
    }
}
