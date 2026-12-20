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

    #[error("fan-control was not found")]
    FanControlNotFound,

    #[error("The administrator permission prompt was declined")]
    ElevationCancelled,

    /// A failure in another process (the administrator helper), as it
    /// reported it: the interface sees the same kind and message.
    #[error("{message}")]
    Remote { kind: String, message: String },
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

    pub fn kind(&self) -> &str {
        match self {
            Error::Message(_) | Error::FanControlNotFound => "message",
            Error::Io { .. } => "io",
            Error::Parse { .. } => "parse",
            Error::Conflict(_) => "conflict",
            Error::AlreadyExists(_) => "alreadyExists",
            Error::ElevationCancelled => "elevationCancelled",
            Error::Remote { kind, .. } => kind,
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

#[cfg(test)]
mod tests {
    use super::*;

    /// The interface matches on `kind` (src/lib/types.ts `ErrorKind`): a
    /// renamed kind would silently turn a conflict into a plain red error.
    #[test]
    fn reaches_the_interface_as_the_kinds_it_matches_on() {
        let json = |e: Error| serde_json::to_value(e).unwrap();
        let cases = [
            (Error::msg("x"), "message"),
            (Error::io("x", std::io::Error::other("y")), "io"),
            (Error::Parse { file: "f".into(), message: "m".into() }, "parse"),
            (Error::Conflict("quiet".into()), "conflict"),
            (Error::AlreadyExists("quiet".into()), "alreadyExists"),
            (Error::ElevationCancelled, "elevationCancelled"),
        ];
        for (error, kind) in cases {
            let value = json(error);
            let object = value.as_object().unwrap();
            assert_eq!(object.len(), 2, "only kind and message: {value}");
            assert_eq!(value["kind"], kind);
            assert!(value["message"].as_str().is_some_and(|m| !m.is_empty()), "{value}");
        }
    }

    #[test]
    fn a_failure_in_another_process_reaches_the_interface_unchanged() {
        let original = Error::Conflict("quiet".into());
        let remote = Error::Remote {
            kind: original.kind().to_string(),
            message: original.to_string(),
        };
        assert_eq!(serde_json::to_value(&remote).unwrap(), serde_json::to_value(&original).unwrap());
    }

    #[test]
    fn messages_say_what_failed_and_why() {
        let io = Error::io("Could not read quiet.toml", std::io::Error::from(std::io::ErrorKind::NotFound));
        let message = serde_json::to_value(io).unwrap()["message"].as_str().unwrap().to_string();
        assert!(message.starts_with("Could not read quiet.toml: "), "{message}");
        assert!(message.len() > "Could not read quiet.toml: ".len(), "the system's reason follows: {message}");

        let parse = Error::Parse { file: "quiet.toml".into(), message: "expected `=`".into() };
        assert_eq!(parse.to_string(), "quiet.toml is not a valid fan-control file: expected `=`");
        assert_eq!(Error::Conflict("quiet".into()).to_string(), "\"quiet\" was changed by another program since it was opened");
    }
}
