//! `GET /v1/github/deck`. One deck takes up to a minute and many calls, so everyone gets the same one.
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::State as Shared;
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use tokio::sync::watch;
use tokio::time::{Instant, timeout};
use veta_github::{Deck, Gh, Options, Public, Repo};

use super::not_set_up;
use crate::App;
use crate::error::Refusal;

/// A deck this young is given again.
const FRESH: Duration = Duration::from_secs(60);
/// The deck itself starts no call after a minute.
const WAIT: Duration = Duration::from_secs(75);
/// A deck with 20 full repositories is far below this.
const MAX_DECK: usize = 16 * 1024 * 1024;

#[derive(Clone)]
pub struct Made {
    at: Instant,
    pub json: Bytes,
    /// For Veta's tool.
    #[cfg_attr(not(feature = "veta"), allow(dead_code))]
    pub deck: Arc<Deck>,
}

#[derive(Default)]
pub struct Kept(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    made: Option<Made>,
    /// Ends when the deck under way is over, whatever became of it.
    under_way: Option<watch::Receiver<()>>,
}

impl Kept {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub async fn deck(Shared(app): Shared<Arc<App>>) -> Result<impl IntoResponse, Refusal> {
    let made = read(&app, WAIT).await?;
    Ok(([(header::CONTENT_TYPE, "application/json")], made.json))
}

/// The kept deck, or a new one if it is there within `wait`. It is made to its end in any case.
pub async fn read(app: &Arc<App>, wait: Duration) -> Result<Made, Refusal> {
    if app.config.github.is_none() {
        return Err(not_set_up("github"));
    }
    let fresh = |inner: &Inner| {
        let made = inner.made.as_ref();
        made.filter(|made| made.at.elapsed() < FRESH).cloned()
    };
    let mut over = {
        let mut inner = app.parts.github.lock();
        if let Some(made) = fresh(&inner) {
            return Ok(made);
        }
        match &inner.under_way {
            // An error on it says that its task has ended without a word.
            Some(over) if over.has_changed().is_ok() => over.clone(),
            _ => {
                let (end, over) = watch::channel(());
                inner.under_way = Some(over.clone());
                let app = app.clone();
                tokio::spawn(async move {
                    let made = make(&app).await;
                    let mut inner = app.parts.github.lock();
                    if made.is_some() {
                        inner.made = made;
                    }
                    inner.under_way = None;
                    drop(end);
                });
                over
            }
        }
    };
    let late = timeout(wait, async { while over.changed().await.is_ok() {} });
    let refusal = |code, say| Refusal::new(StatusCode::GATEWAY_TIMEOUT, code, say).retry(20);
    late.await.map_err(|_| {
        refusal(
            "github_too_slow",
            "GitHub is still being read. Ask again in a moment.",
        )
    })?;
    fresh(&app.parts.github.lock()).ok_or_else(|| {
        refusal(
            "github_failed",
            "The deck could not be made. The other parts go on.",
        )
    })
}

async fn make(app: &App) -> Option<Made> {
    let config = app.config.github.as_ref()?;
    let repos: Option<Vec<Repo>> = config.repos.iter().map(|repo| Repo::parse(repo)).collect();
    let repos = repos?;
    let mut options = Options::new(config.cache.clone());
    options.agents.clone_from(&config.agents);
    let deck = if config.public {
        veta_github::deck(Public::new().ok()?, &repos, &options).await
    } else {
        veta_github::deck(Gh::at(&config.gh), &repos, &options).await
    };
    let deck = Arc::new(deck.ok()?);
    let written = deck.clone();
    let json = tokio::task::spawn_blocking(move || serde_json::to_vec(&*written)).await;
    let json = json.ok()?.ok().filter(|json| json.len() <= MAX_DECK)?;
    Some(Made {
        at: Instant::now(),
        json: json.into(),
        deck,
    })
}
