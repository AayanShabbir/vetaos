//! Only the host can install tools. A preparer makes a proposal, never a commit.
use std::collections::BTreeMap;
use std::future::Future;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::mpsc::Sender;
use tokio::time::timeout;

use crate::{Delta, Error, Limits, Pending, emit};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaModule"))]
#[serde(rename_all = "snake_case")]
pub enum Module {
    Life,
    School,
    Fitness,
    Money,
    Knowledge,
    Engine,
    Settings,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaSource"))]
pub struct Source {
    pub id: String,
    pub label: String,
    pub path: String,
}

/// The adapter supplies provenance separately. Never deserialize a document into this.
#[derive(Clone, Debug, Serialize)]
pub struct Evidence {
    pub source: Source,
    pub text: String,
}

/// The host binds this opaque id to the exact proposed changes and owns confirmation.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaPrepared"))]
pub struct Prepared {
    pub confirm_id: String,
    pub say: String,
    pub changes: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Read,
    Prepare,
}

#[derive(Serialize)]
pub struct Spec {
    pub name: String,
    pub module: Module,
    pub kind: Kind,
    /// Trusted description including the JSON argument shape.
    pub usage: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Call {
    pub name: String,
    pub args: Value,
}

type Handler<T> = Box<dyn Fn(Value) -> Pending<'static, T> + Send + Sync>;

enum HandlerKind {
    Read(Handler<Option<Evidence>>),
    Prepare(Handler<Prepared>),
}

/// Decode exactly once, before entering the host. Use deny_unknown_fields on argument structs.
fn typed<A, F, Fut, T>(f: F) -> Handler<T>
where
    A: DeserializeOwned + Send + 'static,
    F: Fn(A) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<T, Error>> + Send + 'static,
    T: 'static,
{
    Box::new(move |args| match serde_json::from_value(args) {
        Ok(args) => Box::pin(f(args)),
        Err(_) => Box::pin(async { Err(Error::Arguments) }),
    })
}

#[derive(Default)]
pub struct Registry(BTreeMap<String, (Spec, HandlerKind)>);

pub(crate) enum Output {
    Read(Option<Evidence>),
    Prepare(Prepared),
}

pub(crate) fn identifier(value: &str) -> bool {
    (1..=96).contains(&value.len())
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.:-".contains(&c))
}

impl Registry {
    pub fn read<A, F, Fut>(
        &mut self,
        name: &str,
        module: Module,
        usage: &str,
        f: F,
    ) -> Result<(), Error>
    where
        A: DeserializeOwned + Send + 'static,
        F: Fn(A) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<Option<Evidence>, Error>> + Send + 'static,
    {
        self.register(name, module, usage, HandlerKind::Read(typed(f)))
    }

    pub fn prepare<A, F, Fut>(
        &mut self,
        name: &str,
        module: Module,
        usage: &str,
        f: F,
    ) -> Result<(), Error>
    where
        A: DeserializeOwned + Send + 'static,
        F: Fn(A) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<Prepared, Error>> + Send + 'static,
    {
        self.register(name, module, usage, HandlerKind::Prepare(typed(f)))
    }

    fn register(
        &mut self,
        name: &str,
        module: Module,
        usage: &str,
        handler: HandlerKind,
    ) -> Result<(), Error> {
        if !identifier(name)
            || self.0.contains_key(name)
            || usage.len() > 1024
            || self.0.len() >= 64
        {
            return Err(Error::Registry);
        }
        let kind = match handler {
            HandlerKind::Read(_) => Kind::Read,
            HandlerKind::Prepare(_) => Kind::Prepare,
        };
        let spec = Spec {
            name: name.into(),
            module,
            kind,
            usage: usage.into(),
        };
        self.0.insert(name.into(), (spec, handler));
        Ok(())
    }

    pub(crate) fn specs(&self, read_only: bool) -> Vec<&Spec> {
        self.0
            .values()
            .map(|(spec, _)| spec)
            .filter(|spec| !read_only || matches!(spec.kind, Kind::Read))
            .collect()
    }

    pub(crate) async fn run(
        &self,
        call: Call,
        allow_prepare: bool,
        limits: Limits,
        tx: &Sender<Delta>,
    ) -> Result<Output, Error> {
        let (spec, handler) = self.0.get(&call.name).ok_or(Error::UnknownTool)?;
        if !allow_prepare && matches!(handler, HandlerKind::Prepare(_)) {
            return Err(Error::BadPlan);
        }
        if call.args.to_string().len() > limits.bytes {
            return Err(Error::Limit);
        }
        let module = spec.module;
        emit(
            tx,
            Delta::ToolStart {
                name: call.name.clone(),
                module,
            },
        )
        .await?;
        let result = timeout(limits.tool_time, async {
            let output = match handler {
                HandlerKind::Read(f) => Output::Read(f(call.args).await?),
                HandlerKind::Prepare(f) => Output::Prepare(f(call.args).await?),
            };
            output.validate(limits.bytes)?;
            Ok(output)
        })
        .await
        .unwrap_or(Err(Error::Timeout));
        emit(
            tx,
            Delta::ToolEnd {
                name: call.name,
                module,
                ok: result.is_ok(),
            },
        )
        .await?;
        result
    }
}

impl Output {
    fn validate(&self, bytes: usize) -> Result<(), Error> {
        let valid = match self {
            Self::Read(None) => true,
            Self::Read(Some(Evidence { source, text })) => {
                identifier(&source.id)
                    && !text.trim().is_empty()
                    && [&source.label, &source.path]
                        .iter()
                        .all(|s| !s.trim().is_empty() && !s.contains(char::is_control))
                    && text
                        .len()
                        .saturating_add(source.label.len())
                        .saturating_add(source.path.len())
                        .saturating_add(source.id.len())
                        <= bytes
            }
            Self::Prepare(p) => {
                identifier(&p.confirm_id)
                    && !p.say.trim().is_empty()
                    && !p.changes.is_empty()
                    && p.changes.iter().all(|s| !s.trim().is_empty())
                    && p.changes
                        .iter()
                        .fold(p.say.len() + p.confirm_id.len(), |n, s| {
                            n.saturating_add(s.len())
                        })
                        <= bytes
            }
        };
        if valid { Ok(()) } else { Err(Error::Tool) }
    }
}
