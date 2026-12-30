use std::net::{IpAddr, Ipv4Addr};

/// Networks that are never the public web, as (base, prefix length).
const BLOCKED: [(Ipv4Addr, u32); 16] = [
    (Ipv4Addr::new(0, 0, 0, 0), 8),
    (Ipv4Addr::new(10, 0, 0, 0), 8),
    (Ipv4Addr::new(100, 64, 0, 0), 10), // CGNAT and Tailscale
    (Ipv4Addr::new(127, 0, 0, 0), 8),
    (Ipv4Addr::new(168, 63, 129, 16), 32), // Azure metadata, in public space
    (Ipv4Addr::new(169, 254, 0, 0), 16),   // link-local and cloud metadata
    (Ipv4Addr::new(172, 16, 0, 0), 12),
    (Ipv4Addr::new(192, 0, 0, 0), 24),
    (Ipv4Addr::new(192, 0, 2, 0), 24),
    (Ipv4Addr::new(192, 88, 99, 0), 24),
    (Ipv4Addr::new(192, 168, 0, 0), 16),
    (Ipv4Addr::new(198, 18, 0, 0), 15),
    (Ipv4Addr::new(198, 51, 100, 0), 24),
    (Ipv4Addr::new(203, 0, 113, 0), 24),
    (Ipv4Addr::new(224, 0, 0, 0), 4), // multicast
    (Ipv4Addr::new(240, 0, 0, 0), 4), // reserved and broadcast
];

/// True only for public IPv4. Every IPv6 address is refused, which covers loopback, ULA,
/// link-local, IPv4-mapped, NAT64 and home devices that hold a public IPv6 address.
/// shortcut: IPv6-only sites cannot be read, allow 2000::/3 once the host's own prefix is blocked too.
pub fn is_public(ip: IpAddr) -> bool {
    let IpAddr::V4(ip) = ip else { return false };
    !BLOCKED
        .iter()
        .any(|(base, bits)| (ip.to_bits() ^ base.to_bits()) >> (32 - bits) == 0)
}
