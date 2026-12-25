use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use tokio::{net::TcpListener, sync::Semaphore, time};

const MAX_OPEN: usize = 128;
/// Also the time an idle connection stays open.
const HEADER_TIME: Duration = Duration::from_secs(10);

pub async fn serve(listener: TcpListener, router: Router) {
    let mut http = http1::Builder::new();
    http.timer(TokioTimer::new())
        .header_read_timeout(HEADER_TIME);
    let open = Arc::new(Semaphore::new(MAX_OPEN));
    loop {
        // Taken before accept: over the cap, callers wait in the kernel and cost no file here.
        let place = open.clone().acquire_owned().await;
        let place = place.expect("nobody closes this semaphore");
        let socket = match listener.accept().await {
            Ok((socket, _)) => socket,
            Err(error) => {
                eprintln!("veta-core: cannot accept: {}", error.kind());
                time::sleep(Duration::from_millis(100)).await;
                continue;
            }
        };
        // Small frames must not wait for more.
        let _ = socket.set_nodelay(true);
        let service = TowerToHyperService::new(router.clone());
        let connection = http
            .serve_connection(TokioIo::new(socket), service)
            .with_upgrades();
        tokio::spawn(async move {
            // The error only says that the client left. A WebSocket gives its place back here:
            // it has its own cap.
            let _ = connection.await;
            drop(place);
        });
    }
}
