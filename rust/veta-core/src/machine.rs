use std::time::{Duration, UNIX_EPOCH};

use sysinfo::{CpuRefreshKind, System};

use crate::wire::Machine;

/// Facts about the machine the gateway runs on. What the system does not say stays `None`.
pub fn local() -> Machine {
    let mut system = System::new();
    system.refresh_memory();
    system.refresh_cpu_list(CpuRefreshKind::nothing());
    let known = |text: Option<String>| text.filter(|text| !text.trim().is_empty());
    Machine {
        machine_id: "local".into(),
        host: known(System::host_name()),
        os: known(System::name()),
        os_version: known(System::os_version()),
        cpu: known(system.cpus().first().map(|cpu| cpu.brand().trim().into())),
        ram_total_bytes: Some(system.total_memory()).filter(|bytes| *bytes > 0),
        booted_at: Some(System::boot_time())
            .filter(|seconds| *seconds > 0)
            .and_then(|seconds| UNIX_EPOCH.checked_add(Duration::from_secs(seconds)))
            .map(|at| humantime::format_rfc3339_seconds(at).to_string()),
    }
}
