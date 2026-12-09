//! Registered WSL distros read from the per-user Lxss registry key — the
//! same store WSL itself maintains. Enumeration needs no child process and
//! no console-output parsing (UTF-16, localized headers). The `State` value
//! there is a persisted configuration flag, not live run state, so it is
//! deliberately not read; callers that need liveness probe the distro.

use crate::repositories::{IWslDistroRepository, WslDistro};

#[derive(Default, bon::Builder)]
pub struct RegistryWslDistroRepository {}

impl IWslDistroRepository for RegistryWslDistroRepository {
    #[cfg(windows)]
    fn list(&self) -> Vec<WslDistro> {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;

        let Ok(lxss) = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Lxss")
        else {
            return Vec::new();
        };
        lxss.enum_keys()
            .flatten()
            .filter_map(|guid| {
                let key = lxss.open_subkey(guid).ok()?;
                let name: String = key.get_value("DistributionName").ok()?;
                let version: u32 = key.get_value("Version").ok().unwrap_or(2);
                let default_uid: Option<u32> = key.get_value("DefaultUid").ok();
                (!name.is_empty()).then_some(WslDistro {
                    name,
                    version,
                    default_uid,
                })
            })
            .collect()
    }

    #[cfg(not(windows))]
    fn list(&self) -> Vec<WslDistro> {
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Diagnostic against the real machine: `cargo test --lib real_registry -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_registry_lists_distros() {
        let repo = RegistryWslDistroRepository::builder().build();
        println!("{:?}", repo.list());
    }
}
