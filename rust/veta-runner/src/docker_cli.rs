//! Thin wrapper around the docker CLI. Mirrors runner/veta_runner/docker_cli.py.
use std::fmt;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DockerError(pub String);

impl fmt::Display for DockerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for DockerError {}

#[derive(Debug, Clone, Default)]
pub struct ProcOut {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

pub fn log(message: &str) {
    eprintln!("{message}");
}

fn read_all(mut stream: impl Read + Send + 'static) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buffer = Vec::new();
        let _ = stream.read_to_end(&mut buffer);
        buffer
    })
}

/// Run `docker <args>`, capturing stdout and stderr. A missing program or a timeout is a DockerError.
pub fn docker(args: &[String], timeout_s: f64, quiet: bool) -> Result<ProcOut, DockerError> {
    docker_bin("docker", args, timeout_s, quiet)
}

pub fn docker_bin(
    program: &str,
    args: &[String],
    timeout_s: f64,
    quiet: bool,
) -> Result<ProcOut, DockerError> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|exc| {
            if !quiet {
                log(&format!("docker command failed: docker not found ({exc})"));
            }
            DockerError("docker not found".into())
        })?;
    let out_thread = read_all(child.stdout.take().expect("stdout is piped"));
    let err_thread = read_all(child.stderr.take().expect("stderr is piped"));
    let deadline = Instant::now() + Duration::from_secs_f64(timeout_s.max(0.001));
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = out_thread.join();
                    let _ = err_thread.join();
                    if !quiet {
                        let head: Vec<&str> = args.iter().take(2).map(String::as_str).collect();
                        log(&format!(
                            "docker {} timed out after {}s",
                            head.join(" "),
                            timeout_s
                        ));
                    }
                    return Err(DockerError(format!(
                        "docker timeout: {:?}",
                        args.iter().take(2).collect::<Vec<_>>()
                    )));
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(exc) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = out_thread.join();
                let _ = err_thread.join();
                return Err(DockerError(format!("docker failed to run: {exc}")));
            }
        }
    };
    let stdout = out_thread.join().unwrap_or_default();
    let stderr = err_thread.join().unwrap_or_default();
    let code = status.code().unwrap_or(-1);
    let stdout = String::from_utf8_lossy(&stdout).into_owned();
    let stderr = String::from_utf8_lossy(&stderr).into_owned();
    if code != 0 && !quiet {
        let raw = if !stderr.trim().is_empty() {
            stderr.trim()
        } else {
            stdout.trim()
        };
        let detail: String = raw.replace('\n', " ").chars().take(400).collect();
        log(&format!(
            "docker command failed rc={code}: docker {} :: {detail}",
            args.join(" ")
        ));
    }
    Ok(ProcOut {
        code,
        stdout,
        stderr,
    })
}

pub fn docker_ok(args: &[String], timeout_s: f64, quiet: bool) -> Result<String, DockerError> {
    docker_ok_bin("docker", args, timeout_s, quiet)
}

pub fn docker_ok_bin(
    program: &str,
    args: &[String],
    timeout_s: f64,
    quiet: bool,
) -> Result<String, DockerError> {
    let proc = docker_bin(program, args, timeout_s, quiet)?;
    if proc.code != 0 {
        let raw = if !proc.stderr.trim().is_empty() {
            proc.stderr.trim()
        } else {
            proc.stdout.trim()
        };
        let detail: String = raw.chars().take(400).collect();
        let head = args.iter().take(2).cloned().collect::<Vec<_>>().join(" ");
        return Err(DockerError(format!(
            "docker {head} failed rc={}: {detail}",
            proc.code
        )));
    }
    Ok(proc.stdout)
}

pub fn inspect_field(container_id: &str, template: &str, quiet: bool) -> String {
    inspect_field_bin("docker", container_id, template, quiet)
}

pub fn inspect_field_bin(program: &str, container_id: &str, template: &str, quiet: bool) -> String {
    let args = vec![
        "inspect".to_string(),
        "--format".to_string(),
        template.to_string(),
        container_id.to_string(),
    ];
    match docker_bin(program, &args, 30.0, quiet) {
        Ok(proc) if proc.code == 0 => proc.stdout.trim().to_string(),
        _ => String::new(),
    }
}
