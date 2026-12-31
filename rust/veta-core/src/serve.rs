use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use tokio::sync::{Semaphore, watch};
use tokio::task::JoinSet;
use tokio::{net::TcpListener, time};

const MAX_OPEN: usize = 128;
/// Also the time an idle connection stays open.
const HEADER_TIME: Duration = Duration::from_secs(10);

/// Ends after `closing`, once every connection has given its last answer. Dropped earlier, it cuts them.
pub async fn serve(listener: TcpListener, router: Router, closing: watch::Receiver<bool>) {
    let mut http = http1::Builder::new();
    http.timer(TokioTimer::new())
        .header_read_timeout(HEADER_TIME);
    let open = Arc::new(Semaphore::new(MAX_OPEN));
    let mut connections = JoinSet::new();
    let mut closed = pin!(crate::closed(closing.clone()));
    loop {
        let accept = async {
            // Taken before accept: over the cap, callers wait in the kernel and cost no file here.
            let place = open.clone().acquire_owned().await;
            let place = place.expect("nobody closes this semaphore");
            listener.accept().await.map(|(socket, _)| (socket, place))
        };
        let accepted = tokio::select! {
            accepted = accept => accepted,
            Some(_) = connections.join_next() => continue,
            () = &mut closed => break,
        };
        let (socket, place) = match accepted {
            Ok(accepted) => accepted,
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
        let closed = crate::closed(closing.clone());
        connections.spawn(async move {
            let mut connection = pin!(connection);
            // The error only says that the client left.
            tokio::select! {
                _ = &mut connection => {}
                () = closed => {
                    // The answer under way still goes out, and no other request comes in.
                    connection.as_mut().graceful_shutdown();
                    let _ = connection.await;
                }
            }
            // A WebSocket gives its place back here: it has its own cap.
            drop(place);
        });
    }
    drop(listener);
    while connections.join_next().await.is_some() {}
}
