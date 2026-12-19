//! fan-control's configuration file, as fan-control 26.01 reads and writes it.
//!
//! The types mirror fan-control's own (`data/src/config/*.rs` upstream) key for
//! key, so a file this editor saves is one fan-control loads unchanged. Two
//! deliberate differences:
//!
//! - Numbers are `i64` rather than fan-control's `u8`/`u16`, so a file with an
//!   out-of-range value still opens here and can be fixed. [`Config::check`]
//!   refuses to save such a value, since fan-control would reject the file.
//! - Every table keeps the keys it does not know in `extra`, and writes them
//!   back. A newer fan-control that adds a setting does not lose it to an edit
//!   made here.
//!
//! The same types carry the configuration to the interface as JSON, so the
//! interface sees fan-control's own key names (`Control`, `minTemp`, ...).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

/// Keys a table has that this editor does not know, kept as they were.
pub type Extra = BTreeMap<String, toml::Value>;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Config {
    #[serde(default, rename = "Control")]
    pub controls: Vec<Control>,
    #[serde(default, rename = "Fan")]
    pub fans: Vec<Fan>,
    #[serde(default, rename = "Temp")]
    pub temps: Vec<Temp>,
    #[serde(default, rename = "CustomTemp")]
    pub custom_temps: Vec<CustomTemp>,
    #[serde(default, rename = "Graph")]
    pub graphs: Vec<Graph>,
    #[serde(default, rename = "Flat")]
    pub flats: Vec<Flat>,
    #[serde(default, rename = "Linear")]
    pub linears: Vec<Linear>,
    #[serde(default, rename = "Target")]
    pub targets: Vec<Target>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// A fan output (a PWM header or a GPU fan), and the behavior that drives it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Control {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    #[serde(default)]
    pub active: bool,
    #[serde(flatten)]
    pub extra: Extra,
}

/// A fan speed sensor, shown by fan-control and used by nothing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Fan {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// A temperature sensor.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Temp {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CustomTempKind {
    Average,
    Min,
    Max,
}

/// The average, minimum or maximum of several temperature sensors.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CustomTemp {
    pub name: String,
    pub kind: CustomTempKind,
    #[serde(default)]
    pub inputs: Vec<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Coord {
    pub temp: i64,
    pub percent: i64,
}

/// A curve through any number of points.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Graph {
    pub name: String,
    #[serde(default, rename = "coord")]
    pub coords: Vec<Coord>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// A fixed speed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Flat {
    pub name: String,
    pub value: i64,
    #[serde(flatten)]
    pub extra: Extra,
}

/// A straight line between two points, flat outside them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Linear {
    pub name: String,
    #[serde(rename = "minTemp", alias = "min_temp")]
    pub min_temp: i64,
    #[serde(rename = "minSpeed", alias = "min_speed")]
    pub min_speed: i64,
    #[serde(rename = "maxTemp", alias = "max_temp")]
    pub max_temp: i64,
    #[serde(rename = "maxSpeed", alias = "max_speed")]
    pub max_speed: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// Two speeds with hysteresis: load speed from `loadTemp` up, idle speed
/// again once the temperature is back down to `idleTemp`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Target {
    pub name: String,
    #[serde(rename = "idleTemp", alias = "idle_temp")]
    pub idle_temp: i64,
    #[serde(rename = "idleSpeed", alias = "idle_speed")]
    pub idle_speed: i64,
    #[serde(rename = "loadTemp", alias = "load_temp")]
    pub load_temp: i64,
    #[serde(rename = "loadSpeed", alias = "load_speed")]
    pub load_speed: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

impl Config {
    pub fn parse(text: &str, file: &str) -> Result<Config> {
        toml::from_str(text).map_err(|e| Error::Parse {
            file: file.to_string(),
            message: e.to_string(),
        })
    }

    /// The file as fan-control would write it.
    pub fn to_toml(&self) -> Result<String> {
        let text = toml::to_string_pretty(self).map_err(|e| Error::msg(format!("Could not write the configuration: {e}")))?;
        Ok(space_items(&text))
    }

    /// Refuses the values that would make fan-control reject the whole file.
    ///
    /// fan-control stores these numbers as `u8` (temperatures and speeds) and
    /// `u16` (a fixed speed); a value outside that range fails to load, and
    /// fan-control then silently starts with no configuration at all. Values
    /// that fan-control loads but adjusts (a speed above 100, say) are the
    /// interface's to warn about: they do not stop the file from loading.
    pub fn check(&self) -> Result<()> {
        let mut problems = Vec::new();
        let mut byte = |what: String, value: i64| {
            if !(0..=255).contains(&value) {
                problems.push(format!("{what} is {value}, outside 0 to 255"));
            }
        };
        for g in &self.graphs {
            for c in &g.coords {
                byte(format!("A point of \"{}\" has a temperature that", g.name), c.temp);
                byte(format!("A point of \"{}\" has a speed that", g.name), c.percent);
            }
        }
        for l in &self.linears {
            for (field, v) in [("minTemp", l.min_temp), ("minSpeed", l.min_speed), ("maxTemp", l.max_temp), ("maxSpeed", l.max_speed)] {
                byte(format!("{} of \"{}\"", field, l.name), v);
            }
        }
        for t in &self.targets {
            for (field, v) in [("idleTemp", t.idle_temp), ("idleSpeed", t.idle_speed), ("loadTemp", t.load_temp), ("loadSpeed", t.load_speed)] {
                byte(format!("{} of \"{}\"", field, t.name), v);
            }
        }
        for f in &self.flats {
            if !(0..=65535).contains(&f.value) {
                problems.push(format!("The speed of \"{}\" is {}, outside 0 to 65535", f.name, f.value));
            }
        }
        if problems.is_empty() {
            Ok(())
        } else {
            Err(Error::msg(format!(
                "fan-control could not load this configuration: {}",
                problems.join("; ")
            )))
        }
    }
}

/// Lays the file out as fan-control's own example files are: a blank line
/// before each item, and a graph's points on one line,
/// coord = [{ temp = 30, percent = 20 }, ...], rather than a
/// [[Graph.coord]] block per point.
fn space_items(text: &str) -> String {
    let Ok(mut doc) = text.parse::<toml_edit::DocumentMut>() else {
        return text.to_string();
    };
    let mut anything_before = doc.as_table().iter().any(|(_, item)| item.is_value());
    for (_, item) in doc.as_table_mut().iter_mut() {
        if let Some(items) = item.as_array_of_tables_mut() {
            for table in items.iter_mut() {
                table.decor_mut().set_prefix(if anything_before { "\n" } else { "" });
                anything_before = true;
                inline_nested_lists(table);
            }
        }
    }
    doc.to_string()
}

fn inline_nested_lists(table: &mut toml_edit::Table) {
    for (mut key, item) in table.iter_mut() {
        if item.is_array_of_tables() {
            // The key was a block header; let it be formatted as a plain key.
            key.leaf_decor_mut().clear();
            if let toml_edit::Item::ArrayOfTables(list) = std::mem::take(item) {
                let mut array = list.into_array();
                array.fmt();
                *item = toml_edit::Item::Value(toml_edit::Value::Array(array));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The shape fan-control 26.01 writes: empty lists as `Key = []` before
    /// the tables, and items in struct order.
    const WRITTEN_BY_FAN_CONTROL: &str = r#"CustomTemp = []
Graph = []
Flat = []
Linear = []
Target = []

[[Control]]
name = "CPU Fan"
id = "/lpc/nct6687d/0/control/0"
active = true

[[Fan]]
name = "CPU Fan 1"
id = "/lpc/nct6687d/0/fan/0"

[[Temp]]
name = "CPU"
id = "/lpc/nct6687d/0/temperature/0"
"#;

    /// Every item type, as in fan-control's own example configurations.
    const EVERY_TYPE: &str = r#"
[[Control]]
name = "CPU"
id = "/lpc/nct6798d/control/1"
input = "linear1"
active = true

[[Control]]
name = "Case"
input = "curve"
active = false

[[Fan]]
name = "fan1"
id = "fan1-nct6798-isa-0290-fan1_input"

[[Temp]]
name = "Core (Tctl/Tdie)"
id = "/amdcpu/0/temperature/2"

[[Temp]]
name = "GPU"
id = "/gpu-nvidia/0/temperature/0"

[[CustomTemp]]
name = "hottest"
kind = "Max"
inputs = ["Core (Tctl/Tdie)", "GPU"]

[[Graph]]
name = "curve"
input = "hottest"
coord = [{ temp = 30, percent = 20 }, { temp = 60, percent = 50 }, { temp = 80, percent = 100 }]

[[Flat]]
name = "flat1"
value = 70

[[Linear]]
name = "linear1"
input = "Core (Tctl/Tdie)"
minTemp = 10
minSpeed = 10
maxTemp = 70
maxSpeed = 100

[[Target]]
name = "target1"
input = "GPU"
idleTemp = 40
idleSpeed = 10
loadTemp = 70
loadSpeed = 100
"#;

    #[test]
    fn reads_a_file_written_by_fan_control() {
        let config = Config::parse(WRITTEN_BY_FAN_CONTROL, "my config.toml").unwrap();
        assert_eq!(config.controls.len(), 1);
        assert_eq!(config.controls[0].id.as_deref(), Some("/lpc/nct6687d/0/control/0"));
        assert!(config.controls[0].active);
        assert_eq!(config.controls[0].input, None);
        assert_eq!(config.fans[0].name, "CPU Fan 1");
        assert!(config.graphs.is_empty());
        assert!(config.extra.is_empty(), "the empty lists are known tables, not extras: {:?}", config.extra);
    }

    #[test]
    fn reads_every_item_type() {
        let config = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        assert_eq!(config.controls[1].input.as_deref(), Some("curve"));
        assert_eq!(config.custom_temps[0].kind, CustomTempKind::Max);
        assert_eq!(config.custom_temps[0].inputs, vec!["Core (Tctl/Tdie)", "GPU"]);
        assert_eq!(config.graphs[0].coords.len(), 3);
        assert_eq!(config.graphs[0].coords[2], Coord { temp: 80, percent: 100 });
        assert_eq!(config.flats[0].value, 70);
        assert_eq!(config.linears[0].max_temp, 70);
        assert_eq!(config.targets[0].idle_speed, 10);
    }

    #[test]
    fn reads_the_snake_case_spellings_fan_control_accepts() {
        let text = r#"
[[Linear]]
name = "l"
min_temp = 1
min_speed = 2
max_temp = 3
max_speed = 4
"#;
        let config = Config::parse(text, "old.toml").unwrap();
        assert_eq!((config.linears[0].min_temp, config.linears[0].max_speed), (1, 4));
        assert!(config.linears[0].extra.is_empty());
        assert!(config.to_toml().unwrap().contains("minTemp = 1"));
    }

    #[test]
    fn writes_what_it_read() {
        for (text, file) in [(WRITTEN_BY_FAN_CONTROL, "a.toml"), (EVERY_TYPE, "b.toml")] {
            let config = Config::parse(text, file).unwrap();
            let written = config.to_toml().unwrap();
            let again = Config::parse(&written, file).unwrap();
            assert_eq!(config, again, "round trip changed the configuration; written:\n{written}");
        }
    }

    #[test]
    fn keeps_keys_it_does_not_know() {
        let text = r#"
future_top_level = "kept"

[[Graph]]
name = "curve"
smoothing = 3
coord = [{ temp = 30, percent = 20 }]

[[Control]]
name = "CPU"
active = true
min_rpm = 300

[[SomethingNew]]
name = "x"
"#;
        let config = Config::parse(text, "future.toml").unwrap();
        assert_eq!(config.graphs[0].extra.get("smoothing"), Some(&toml::Value::Integer(3)));
        assert_eq!(config.controls[0].extra.get("min_rpm"), Some(&toml::Value::Integer(300)));
        assert!(config.extra.contains_key("future_top_level"));
        assert!(config.extra.contains_key("SomethingNew"));

        let again = Config::parse(&config.to_toml().unwrap(), "future.toml").unwrap();
        assert_eq!(config, again);
    }

    #[test]
    fn survives_the_trip_through_json_to_the_interface() {
        let config = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        let json = serde_json::to_string(&config).unwrap();
        assert!(json.contains("\"minTemp\":10"), "the interface sees fan-control's key names: {json}");
        assert!(json.contains("\"Control\":["));
        let back: Config = serde_json::from_str(&json).unwrap();
        assert_eq!(config, back);
    }

    #[test]
    fn leaves_out_missing_optional_keys() {
        let config = Config {
            controls: vec![Control {
                name: "CPU".into(),
                id: None,
                input: None,
                active: false,
                extra: Extra::new(),
            }],
            ..Default::default()
        };
        let written = config.to_toml().unwrap();
        assert!(!written.contains("id ="), "{written}");
        assert!(!written.contains("input ="), "{written}");
        assert!(written.contains("active = false"), "fan-control requires active: {written}");
    }

    #[test]
    fn refuses_values_fan_control_cannot_load() {
        let mut config = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        assert!(config.check().is_ok());
        config.graphs[0].coords[0].temp = 300;
        let message = config.check().unwrap_err().to_string();
        assert!(message.contains("300"), "{message}");

        let mut config = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        config.linears[0].min_speed = -1;
        assert!(config.check().is_err());

        // Above 100 is adjusted by fan-control, not rejected: not ours to refuse.
        let mut config = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        config.flats[0].value = 150;
        assert!(config.check().is_ok());
    }

    #[test]
    fn separates_items_with_a_blank_line_as_fan_control_does() {
        let written = Config::parse(EVERY_TYPE, "x").unwrap().to_toml().unwrap();
        assert!(written.starts_with("[[Control]]\n"), "{written}");
        assert!(written.contains("active = true\n\n[[Control]]\n"), "{written}");
        assert!(
            written.contains("coord = [{ temp = 30, percent = 20 }, { temp = 60, percent = 50 }, { temp = 80, percent = 100 }]\n"),
            "a graph's points on one line: {written}"
        );
        assert!(!written.contains("[[Graph.coord]]"), "{written}");
        assert!(written.contains("value = 70\n\n[[Linear]]\n"), "{written}");
        assert!(!written.contains("\n\n\n"), "{written}");
    }

    #[test]
    fn reports_which_file_failed_to_parse() {
        let err = Config::parse("[[Graph]]\nname = 3\n", "broken.toml").unwrap_err();
        assert!(err.to_string().contains("broken.toml"), "{err}");
    }

    #[test]
    fn reads_graph_points_written_as_blocks() {
        // The other way TOML spells a list of tables, as a generic TOML
        // writer (or a hand edit) lays it out.
        let text = r#"
[[Graph]]
name = "curve"
input = "CPU"

[[Graph.coord]]
temp = 30
percent = 20

[[Graph.coord]]
temp = 70
percent = 100
"#;
        let config = Config::parse(text, "blocks.toml").unwrap();
        assert_eq!(config.graphs[0].coords, [Coord { temp: 30, percent: 20 }, Coord { temp: 70, percent: 100 }]);
        assert!(config.graphs[0].extra.is_empty());
    }

    #[test]
    fn refuses_exactly_the_values_outside_fan_controls_number_types() {
        let base = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        type Edit = fn(&mut Config, i64);
        // fan-control's u8 fields: temperatures and speeds.
        let bytes: [(&str, Edit); 10] = [
            ("point temperature", |c, v| c.graphs[0].coords[1].temp = v),
            ("point speed", |c, v| c.graphs[0].coords[1].percent = v),
            ("minTemp", |c, v| c.linears[0].min_temp = v),
            ("minSpeed", |c, v| c.linears[0].min_speed = v),
            ("maxTemp", |c, v| c.linears[0].max_temp = v),
            ("maxSpeed", |c, v| c.linears[0].max_speed = v),
            ("idleTemp", |c, v| c.targets[0].idle_temp = v),
            ("idleSpeed", |c, v| c.targets[0].idle_speed = v),
            ("loadTemp", |c, v| c.targets[0].load_temp = v),
            ("loadSpeed", |c, v| c.targets[0].load_speed = v),
        ];
        for (what, edit) in bytes {
            for (value, loads) in [(0, true), (255, true), (-1, false), (256, false)] {
                let mut config = base.clone();
                edit(&mut config, value);
                assert_eq!(config.check().is_ok(), loads, "{what} = {value}");
            }
        }
        // A fixed speed is a u16.
        for (value, loads) in [(0, true), (65535, true), (-1, false), (65536, false)] {
            let mut config = base.clone();
            config.flats[0].value = value;
            assert_eq!(config.check().is_ok(), loads, "fixed speed = {value}");
        }
    }

    #[test]
    fn names_with_quotes_backslashes_and_any_script_survive_a_save() {
        let mut config = Config::parse(EVERY_TYPE, "every.toml").unwrap();
        for name in ["Fan \"A\" \\ left", "Ventilador ção", "CPU 風扇", "tab\there"] {
            config.controls[0].name = name.to_string();
            config.temps[0].name = name.to_string();
            config.linears[0].input = Some(name.to_string());
            let again = Config::parse(&config.to_toml().unwrap(), "x").unwrap();
            assert_eq!(again, config, "{name:?}");
        }
    }

    #[test]
    fn writes_an_empty_configuration_with_every_list_as_fan_control_does() {
        let written = Config::default().to_toml().unwrap();
        for key in ["Control", "Fan", "Temp", "CustomTemp", "Graph", "Flat", "Linear", "Target"] {
            assert!(written.contains(&format!("{key} = []\n")), "{key}: {written}");
        }
        assert_eq!(Config::parse(&written, "x").unwrap(), Config::default());
    }
}
