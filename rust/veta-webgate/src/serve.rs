use std::{collections::HashMap, net::IpAddr, sync::Arc, time::Duration};

use axum::Extension;
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use tokio::{net::TcpListener, sync::Semaphore, time};

use crate::gate::{Gate, Place, router};

const MAX_OPEN: usize = 128;
/// Half of the gate's fetch slots, so one container can never hold them all.
// shortcut: counts by address, count by run when one run has several containers.
pub const MAX_OPEN_PER_PEER: usize = 8;

/// One request per connection. Every connection has a fixed end, so a client that sends
/// nothing or never reads its reply gives its place back.
pub async fn serve(listener: TcpListener, gate: Gate) {
    let life = gate.header_time + gate.max_time + gate.send_time;
    let mut http = http1::Builder::new();
    http.timer(TokioTimer::new())
        .header_read_timeout(gate.header_time)
        .keep_alive(false);
    let router = router(gate);
    let open = Arc::new(Semaphore::new(MAX_OPEN));
    let mut peers: HashMap<IpAddr, Arc<Semaphore>> = HashMap::new();
    loop {
        // Taken before accept: over the cap, callers wait in the kernel and cost no file here.
        let place = open.clone().acquire_owned().await;
        let place = place.expect("nobody closes this semaphore");
        let (socket, peer) = match listener.accept().await {
            Ok(accepted) => accepted,
            Err(error) => {
                eprintln!("cannot accept: {error}");
                time::sleep(Duration::from_millis(100)).await;
                continue;
            }
        };
        peers.retain(|_, places| places.available_permits() < MAX_OPEN_PER_PEER);
        let places = peers
            .entry(peer.ip())
            .or_insert_with(|| Arc::new(Semaphore::new(MAX_OPEN_PER_PEER)));
        let Ok(peer_place) = places.clone().try_acquire_owned() else {
            continue;
        };
        let place = Place::new((place, peer_place));
        let service = TowerToHyperService::new(router.clone().layer(Extension(place.clone())));
        let connection = http.serve_connection(TokioIo::new(socket), service);
        tokio::spawn(async move {
            let _place = place;
            // Both errors only say that the client left or ran out of time.
            let _ = time::timeout(life, connection).await;
        });
    }
}
