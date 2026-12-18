use serde::{Serialize, Serializer};

/// Every failure a command can report to the interface.
///
/// It reaches the frontend as `{ kind, message }`: `kind` lets the interface
/// react to particular failures (a conflict offers to reload, a cancelled
/// permission prompt is not worth a red error), `message` is shown as is.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Message(String),

    #[error("{context}: {source}")]
    Io {
        context: String,
        #[source]
        source: std::io::Error,
    },

    #[error("{file} is not a valid fan-control file: {message}")]
    Parse { file: String, message: String },

    #[error("\"{0}\" was changed by another program since it was opened")]
    Conflict(String),

    #[error("A configuration named \"{0}\" already exists")]
    AlreadyExists(String),

    #[error("The administrator permission prompt was declined")]
    ElevationCancelled,
}

impl Error {
    pub fn msg(message: impl Into<String>) -> Self {
        Error::Message(message.into())
    }

    pub fn io(context: impl Into<String>, source: std::io::Error) -> Self {
        Error::Io {
            context: context.into(),
            source,
        }
    }

    fn kind(&self) -> &'static str {
        match self {
            Error::Message(_) => "message",
            Error::Io { .. } => "io",
            Error::Parse { .. } => "parse",
            Error::Conflict(_) => "conflict",
            Error::AlreadyExists(_) => "alreadyExists",
            Error::ElevationCancelled => "elevationCancelled",
        }
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut s = serializer.serialize_struct("Error", 2)?;
        s.serialize_field("kind", self.kind())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

pub type Result<T> = std::result::Result<T, Error>;
