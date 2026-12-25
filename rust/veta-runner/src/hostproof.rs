//! Proof that the host has no address on the network of a run.
//! Mirrors runner/veta_runner/hostproof.py.
use crate::docker_cli::{DockerError, docker_bin};

pub const PROBE: &str = concat!(
    "import errno,socket,sys\n",
    "host,port,limit=sys.argv[1],int(sys.argv[2]),float(sys.argv[3])\n",
    "try:\n",
    "    socket.create_connection((host, port), limit).close()\n",
    "    print('connected')\n",
    "except OSError as e:\n",
    "    if isinstance(e, (socket.timeout, TimeoutError)):\n",
    "        print('timeout')\n",
    "    elif e.errno in (errno.ECONNREFUSED, 111):\n",
    "        print('refused')\n",
    "    elif e.errno in (errno.ENETUNREACH, errno.EHOSTUNREACH, 101, 113):\n",
    "        print('noroute')\n",
    "    else:\n",
    "        print('error')\n",
);
pub fn network_gateway(network: &str) -> Result<Option<String>, DockerError> {
    network_gateway_bin("docker", network)
}

pub fn network_gateway_bin(program: &str, network: &str) -> Result<Option<String>, DockerError> {
    let args: Vec<String> = ["network", "inspect", network]
        .iter()
        .map(|value| value.to_string())
        .collect();
    let proc = docker_bin(program, &args, 30.0, true)?;
    if proc.code != 0 {
        return Err(DockerError(format!("network inspect failed for {network}")));
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&proc.stdout) else {
        return Ok(None);
    };
    let Some(info) = value.as_array().and_then(|items| items.first()) else {
        return Ok(None);
    };
    let Some(config) = info
        .get("IPAM")
        .and_then(|ipam| ipam.get("Config"))
        .and_then(|config| config.as_array())
    else {
        return Ok(None);
    };
    for entry in config {
        if let Some(gateway) = entry.get("Gateway").and_then(|value| value.as_str())
            && !gateway.is_empty()
        {
            return Ok(Some(gateway.to_string()));
        }
    }
    Ok(None)
}

pub fn host_answers(
    container: &str,
    gateway: &str,
    port: u16,
    timeout_s: f64,
) -> Result<bool, DockerError> {
    host_answers_bin("docker", container, gateway, port, timeout_s)
}

pub fn host_answers_bin(
    program: &str,
    container: &str,
    gateway: &str,
    port: u16,
    timeout_s: f64,
) -> Result<bool, DockerError> {
    let args: Vec<String> = vec![
        "exec".into(),
        container.into(),
        "python".into(),
        "-c".into(),
        PROBE.into(),
        gateway.into(),
        port.to_string(),
        timeout_s.to_string(),
    ];
    let proc = docker_bin(program, &args, timeout_s + 10.0, true)?;
    if proc.code != 0 {
        return Err(DockerError(format!(
            "host probe could not run in {container} (rc={})",
            proc.code
        )));
    }
    let word = proc.stdout.trim();
    Ok(!(word == "noroute" || word == "timeout"))
}

pub fn check_network(network: &str, container: &str) -> Result<(), DockerError> {
    check_network_bin("docker", network, container)
}

pub fn check_network_bin(program: &str, network: &str, container: &str) -> Result<(), DockerError> {
    let Some(gateway) = network_gateway_bin(program, network)? else {
        return Ok(());
    };
    if host_answers_bin(program, container, &gateway, 9, 3.0)? {
        return Err(DockerError(format!(
            "the host answers at {gateway} on network {network}"
        )));
    }
    Ok(())
}
