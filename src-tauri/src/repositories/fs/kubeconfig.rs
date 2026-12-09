//! kubeconfig documents and minikube profiles read from disk: the Windows
//! user's `KUBECONFIG` files (falling back to `~/.kube/config`), and each WSL
//! distro's default-user files through the `\\wsl.localhost` share. Parsing
//! is the kube crate's job; this repository only locates and reads the files.

use std::path::{Path, PathBuf};

use kube::config::Kubeconfig;

use crate::repositories::IKubeconfigRepository;

#[derive(bon::Builder)]
pub struct FsKubeconfigRepository {
    /// The Windows home directory; `None` when unknown.
    home: Option<PathBuf>,
    /// Files listed in `KUBECONFIG`, in order; `None` when unset. Injected
    /// (rather than read from the environment here) so tests can pin it.
    kubeconfig_paths: Option<Vec<PathBuf>>,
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

/// The files listed in `KUBECONFIG` (empty entries ignored), or `None` when
/// the variable is unset or lists nothing.
pub fn kubeconfig_paths() -> Option<Vec<PathBuf>> {
    let value = std::env::var_os("KUBECONFIG")?;
    let paths: Vec<PathBuf> = std::env::split_paths(&value)
        .filter(|path| !path.as_os_str().is_empty())
        .collect();
    (!paths.is_empty()).then_some(paths)
}

impl FsKubeconfigRepository {
    fn wsl_root(&self) -> PathBuf {
        self.wsl_root
            .clone()
            .unwrap_or_else(|| PathBuf::from(r"\\wsl.localhost"))
    }

    /// Home directories inside a distro. When the default user is known,
    /// only that user's home — the one `wsl.exe -d <distro>` runs as — so
    /// discovery never pairs one user's kubeconfig with another's lifecycle.
    /// Unknown user (or no passwd entry): fall back to every home.
    fn wsl_homes(&self, distro: &str, default_uid: Option<u32>) -> Vec<PathBuf> {
        let base = self.wsl_root().join(distro);
        if let Some(uid) = default_uid {
            if uid == 0 {
                return vec![base.join("root")];
            }
            if let Some(user) = Self::passwd_user(&base, uid) {
                return vec![base.join("home").join(user)];
            }
        }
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

    /// The user name for `uid` from the distro's `/etc/passwd`.
    fn passwd_user(base: &Path, uid: u32) -> Option<String> {
        let text = std::fs::read_to_string(base.join("etc").join("passwd")).ok()?;
        text.lines().find_map(|line| {
            let mut fields = line.split(':');
            let name = fields.next()?;
            let _password = fields.next()?;
            let entry_uid = fields.next()?.parse::<u32>().ok()?;
            (entry_uid == uid).then(|| name.to_string())
        })
    }

    fn read_kubeconfig(home: &Path) -> Option<Kubeconfig> {
        let path = home.join(".kube").join("config");
        match Kubeconfig::read_from(&path) {
            Ok(kubeconfig) => Some(kubeconfig),
            Err(err) => {
                // A missing file is normal; a present-but-broken one is not.
                if path.exists() {
                    log::warn!("kubeconfig {}: {err}", path.display());
                }
                None
            }
        }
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
        // KUBECONFIG wins over ~/.kube/config, merged first-file-wins like
        // kubectl. Only when none of its files is readable do we fall back.
        if let Some(paths) = &self.kubeconfig_paths {
            let mut merged: Option<Kubeconfig> = None;
            for path in paths {
                match Kubeconfig::read_from(path) {
                    Ok(next) => {
                        merged = Some(match merged {
                            Some(base) => match base.clone().merge(next) {
                                Ok(merged) => merged,
                                Err(err) => {
                                    log::warn!("kubeconfig merge {}: {err}", path.display());
                                    base
                                }
                            },
                            None => next,
                        });
                    }
                    Err(err) => log::warn!("kubeconfig {}: {err}", path.display()),
                }
            }
            if merged.is_some() {
                return merged;
            }
        }
        self.home.as_deref().and_then(Self::read_kubeconfig)
    }

    fn wsl(&self, distro: &str, default_uid: Option<u32>) -> Option<Kubeconfig> {
        self.wsl_homes(distro, default_uid)
            .iter()
            .find_map(|home| Self::read_kubeconfig(home))
    }

    fn minikube_profiles(&self, distro: Option<&str>, default_uid: Option<u32>) -> Vec<String> {
        let mut names: Vec<String> = match distro {
            None => self
                .home
                .as_deref()
                .map(Self::profiles_in)
                .unwrap_or_default(),
            Some(distro) => self
                .wsl_homes(distro, default_uid)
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
        assert_eq!(
            repo.minikube_profiles(None, None),
            vec!["minikube".to_string()]
        );
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn kubeconfig_env_wins_over_the_home_default() {
        let home = temp_root("env-home");
        std::fs::create_dir_all(home.join(".kube")).unwrap();
        std::fs::write(home.join(".kube").join("config"), KUBECONFIG).unwrap();
        let env_file = temp_root("env-file").join("config");
        std::fs::create_dir_all(env_file.parent().unwrap()).unwrap();
        std::fs::write(
            &env_file,
            KUBECONFIG
                .replace("minikube", "from-env")
                .replace("18443", "28443"),
        )
        .unwrap();

        let repo = FsKubeconfigRepository::builder()
            .home(home.clone())
            .kubeconfig_paths(vec![env_file.clone()])
            .build();
        let kubeconfig = repo.windows().expect("kubeconfig");
        assert_eq!(kubeconfig.contexts[0].name, "from-env");
        let _ = std::fs::remove_dir_all(home);
        let _ = std::fs::remove_dir_all(env_file.parent().unwrap());
    }

    #[test]
    fn kubeconfig_env_merges_multiple_files_first_wins() {
        let dir = temp_root("env-merge");
        std::fs::create_dir_all(&dir).unwrap();
        let first = dir.join("first");
        let second = dir.join("second");
        std::fs::write(&first, KUBECONFIG).unwrap();
        std::fs::write(
            &second,
            KUBECONFIG
                .replace("minikube", "second-context")
                .replace("18443", "38443"),
        )
        .unwrap();

        let repo = FsKubeconfigRepository::builder()
            .kubeconfig_paths(vec![first, second])
            .build();
        let kubeconfig = repo.windows().expect("kubeconfig");
        let names: Vec<&str> = kubeconfig
            .contexts
            .iter()
            .map(|c| c.name.as_str())
            .collect();
        assert_eq!(names, vec!["minikube", "second-context"]);
        // The first file to set current-context keeps it.
        assert_eq!(kubeconfig.current_context.as_deref(), Some("minikube"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn unreadable_kubeconfig_env_falls_back_to_home() {
        let home = temp_root("env-fallback");
        std::fs::create_dir_all(home.join(".kube")).unwrap();
        std::fs::write(home.join(".kube").join("config"), KUBECONFIG).unwrap();

        let repo = FsKubeconfigRepository::builder()
            .home(home.clone())
            .kubeconfig_paths(vec![home.join("does-not-exist")])
            .build();
        assert!(repo.windows().is_some());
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
        assert!(repo.wsl("Ubuntu-26.04", None).is_some());
        assert!(repo.wsl("No-Such-Distro", None).is_none());
        assert_eq!(
            repo.minikube_profiles(Some("Ubuntu-26.04"), None),
            vec!["minikube".to_string()]
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn wsl_reads_only_the_default_users_home() {
        let root = temp_root("wsl-two-homes");
        let distro = root.join("Ubuntu-26.04");
        // Alice (uid 1000) has the cluster; Bob (uid 1001) has another.
        for (user, context) in [("alice", "alice-cluster"), ("bob", "bob-cluster")] {
            let home = distro.join("home").join(user);
            std::fs::create_dir_all(home.join(".kube")).unwrap();
            std::fs::write(
                home.join(".kube").join("config"),
                KUBECONFIG.replace("minikube", context),
            )
            .unwrap();
            std::fs::create_dir_all(home.join(".minikube").join("profiles").join(context)).unwrap();
        }
        std::fs::create_dir_all(distro.join("etc")).unwrap();
        std::fs::write(
            distro.join("etc").join("passwd"),
            "root:x:0:0::/root:/bin/bash\nalice:x:1000:1000::/home/alice:/bin/bash\nbob:x:1001:1001::/home/bob:/bin/bash\n",
        )
        .unwrap();

        let repo = FsKubeconfigRepository::builder()
            .wsl_root(root.clone())
            .build();
        // The default user is Bob: only his kubeconfig and profiles surface.
        let kubeconfig = repo.wsl("Ubuntu-26.04", Some(1001)).expect("kubeconfig");
        assert_eq!(kubeconfig.contexts[0].name, "bob-cluster");
        assert_eq!(
            repo.minikube_profiles(Some("Ubuntu-26.04"), Some(1001)),
            vec!["bob-cluster".to_string()]
        );
        // uid 0 is root, whose home is /root, not /home/root.
        std::fs::create_dir_all(distro.join("root").join(".kube")).unwrap();
        std::fs::write(
            distro.join("root").join(".kube").join("config"),
            KUBECONFIG.replace("minikube", "root-cluster"),
        )
        .unwrap();
        let kubeconfig = repo.wsl("Ubuntu-26.04", Some(0)).expect("kubeconfig");
        assert_eq!(kubeconfig.contexts[0].name, "root-cluster");
        // Unknown uid falls back to scanning every home (first match wins).
        assert!(repo.wsl("Ubuntu-26.04", Some(4242)).is_some());
        assert!(repo.wsl("Ubuntu-26.04", None).is_some());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn missing_files_yield_nothing() {
        let repo = FsKubeconfigRepository::builder()
            .home(temp_root("missing"))
            .wsl_root(temp_root("missing-wsl"))
            .build();
        assert!(repo.windows().is_none());
        assert!(repo.wsl("Ubuntu", None).is_none());
        assert!(repo.minikube_profiles(None, None).is_empty());
        assert!(repo.minikube_profiles(Some("Ubuntu"), None).is_empty());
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
                repo.wsl(&distro.name, distro.default_uid).is_some(),
                repo.minikube_profiles(Some(&distro.name), distro.default_uid)
            );
        }
    }
}
