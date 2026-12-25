//! The allow-list: the only record types that are ever read, with their units.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Day {
    /// The last reading of the day.
    Last,
    Mean,
    /// A total in which every moment counts once.
    Sum,
    Sleep,
}

#[derive(Debug)]
pub struct Signal {
    pub id: &'static str,
    pub unit: &'static str,
    /// The unit inside a sentence.
    pub said: &'static str,
    pub label: &'static str,
    pub kind: &'static str,
    pub day: Day,
    /// Anything outside is a mistake of the sender and is counted as implausible.
    pub plausible: (f64, f64),
    /// The usual range is never narrower than this on either side of the median.
    pub least: f64,
    pub decimals: i32,
}

/// The place in this list is the number in the database: append only.
pub static SIGNALS: [Signal; 11] = [
    Signal {
        id: "resting_hr",
        unit: "bpm",
        said: " bpm",
        label: "Resting heart rate",
        kind: "HKQuantityTypeIdentifierRestingHeartRate",
        day: Day::Last,
        plausible: (20.0, 200.0),
        least: 2.0,
        decimals: 0,
    },
    Signal {
        id: "hrv_sdnn",
        unit: "ms",
        said: " ms",
        label: "Heart rate variability",
        kind: "HKQuantityTypeIdentifierHeartRateVariabilitySDNN",
        day: Day::Mean,
        plausible: (1.0, 500.0),
        least: 4.0,
        decimals: 0,
    },
    Signal {
        id: "sleep_hours",
        unit: "h",
        said: " h",
        label: "Sleep",
        kind: "HKCategoryTypeIdentifierSleepAnalysis",
        day: Day::Sleep,
        plausible: (0.0, 24.0),
        least: 0.5,
        decimals: 1,
    },
    Signal {
        id: "respiratory_rate",
        unit: "br/min",
        said: " breaths a minute",
        label: "Respiratory rate",
        kind: "HKQuantityTypeIdentifierRespiratoryRate",
        day: Day::Mean,
        plausible: (4.0, 60.0),
        least: 0.6,
        decimals: 1,
    },
    Signal {
        id: "spo2",
        unit: "%",
        said: "%",
        label: "Oxygen saturation",
        kind: "HKQuantityTypeIdentifierOxygenSaturation",
        day: Day::Mean,
        plausible: (50.0, 100.0),
        least: 1.0,
        decimals: 1,
    },
    Signal {
        id: "wrist_temp",
        unit: "degC",
        said: " °C",
        label: "Wrist temperature asleep",
        kind: "HKQuantityTypeIdentifierAppleSleepingWristTemperature",
        day: Day::Last,
        plausible: (25.0, 45.0),
        least: 0.2,
        decimals: 2,
    },
    Signal {
        id: "vo2max",
        unit: "ml/kg/min",
        said: " ml/kg/min",
        label: "VO2max",
        kind: "HKQuantityTypeIdentifierVO2Max",
        day: Day::Last,
        plausible: (5.0, 100.0),
        least: 1.0,
        decimals: 1,
    },
    Signal {
        id: "steps",
        unit: "count",
        said: "",
        label: "Step count",
        kind: "HKQuantityTypeIdentifierStepCount",
        day: Day::Sum,
        plausible: (0.0, 200_000.0),
        least: 500.0,
        decimals: 0,
    },
    Signal {
        id: "active_energy",
        unit: "kcal",
        said: " kcal",
        label: "Active energy",
        kind: "HKQuantityTypeIdentifierActiveEnergyBurned",
        day: Day::Sum,
        plausible: (0.0, 20_000.0),
        least: 50.0,
        decimals: 0,
    },
    Signal {
        id: "exercise_minutes",
        unit: "min",
        said: " min",
        label: "Exercise time",
        kind: "HKQuantityTypeIdentifierAppleExerciseTime",
        day: Day::Sum,
        plausible: (0.0, 1440.0),
        least: 10.0,
        decimals: 0,
    },
    Signal {
        id: "weight",
        unit: "kg",
        said: " kg",
        label: "Weight",
        kind: "HKQuantityTypeIdentifierBodyMass",
        day: Day::Last,
        plausible: (2.0, 500.0),
        least: 0.5,
        decimals: 1,
    },
];

/// How a moment of sleep is stored. Being in bed is not sleep and is not kept.
pub const AWAKE: f64 = 1.0;
pub const ASLEEP: f64 = 2.0;
pub const CORE: f64 = 3.0;
pub const DEEP: f64 = 4.0;
pub const REM: f64 = 5.0;

impl Signal {
    pub fn find(kind: &str) -> Option<&'static Self> {
        SIGNALS.iter().find(|signal| signal.kind == kind)
    }

    pub fn number(&self) -> i64 {
        let place = SIGNALS.iter().position(|signal| signal.id == self.id);
        place.map_or(-1, |place| place as i64)
    }

    /// One record stands for a night, which belongs to the morning: its end counts, not its start.
    pub fn is_night(&self) -> bool {
        self.day == Day::Sleep || self.id == "wrist_temp"
    }

    pub fn round(&self, value: f64) -> f64 {
        round(value, self.decimals)
    }

    /// Into the unit of this signal; `None` when the unit is not known. Never a guess.
    pub fn convert(&self, value: f64, unit: &str) -> Option<f64> {
        match self.unit {
            "bpm" | "br/min" => per_minute(value, unit),
            "ms" => match unit {
                "ms" => Some(value),
                "s" => Some(value * 1000.0),
                _ => None,
            },
            // HealthKit's percent is a share: 0.97 is 97 %.
            "%" => (unit == "%").then_some(value * 100.0),
            "degC" => match unit {
                "degC" => Some(value),
                "degF" => Some((value - 32.0) / 1.8),
                "K" => Some(value - 273.15),
                _ => None,
            },
            "ml/kg/min" => {
                // Written as mL/min·kg, ml/(kg*min) or ml/kg/min, depending on the version.
                let bare: String = unit.chars().filter(char::is_ascii_alphabetic).collect();
                let bare = bare.to_ascii_lowercase();
                (bare == "mlminkg" || bare == "mlkgmin").then_some(value)
            }
            "count" => (unit == "count").then_some(value),
            "kcal" => energy(value, unit),
            "min" => minutes(value, unit),
            "kg" => match unit {
                "kg" => Some(value),
                "g" => Some(value / 1000.0),
                "lb" => Some(value * 0.453_592_37),
                "oz" => Some(value * 0.028_349_523_125),
                "st" => Some(value * 6.350_293_18),
                _ => None,
            },
            _ => None,
        }
    }
}

pub fn per_minute(value: f64, unit: &str) -> Option<f64> {
    match unit {
        "count/min" => Some(value),
        "count/s" | "Hz" => Some(value * 60.0),
        _ => None,
    }
}

/// "Cal" is the kilocalorie on food labels, "cal" the small one.
pub fn energy(value: f64, unit: &str) -> Option<f64> {
    match unit {
        "kcal" | "Cal" => Some(value),
        "cal" => Some(value / 1000.0),
        "kJ" => Some(value / 4.184),
        "J" => Some(value / 4184.0),
        _ => None,
    }
}

pub fn minutes(value: f64, unit: &str) -> Option<f64> {
    match unit {
        "min" => Some(value),
        "s" => Some(value / 60.0),
        "hr" | "h" => Some(value * 60.0),
        _ => None,
    }
}

pub fn round(value: f64, decimals: i32) -> f64 {
    let scale = 10f64.powi(decimals);
    // Adding zero turns -0 into 0.
    (value * scale).round() / scale + 0.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn units_are_converted_and_never_guessed() {
        let to = |id: &str, value, unit| {
            let signal = SIGNALS.iter().find(|signal| signal.id == id).unwrap();
            signal.convert(value, unit).map(|value| round(value, 3))
        };
        assert_eq!(to("resting_hr", 1.0, "count/s"), Some(60.0));
        assert_eq!(to("hrv_sdnn", 0.05, "s"), Some(50.0));
        assert_eq!(to("spo2", 0.97, "%"), Some(97.0));
        assert_eq!(to("wrist_temp", 95.0, "degF"), Some(35.0));
        for unit in ["mL/min·kg", "ml/(kg*min)", "ml/kg/min"] {
            assert_eq!(to("vo2max", 40.0, unit), Some(40.0));
        }
        assert_eq!(to("active_energy", 418.4, "kJ"), Some(100.0));
        assert_eq!(to("active_energy", 100.0, "Cal"), Some(100.0));
        assert_eq!(to("active_energy", 100.0, "cal"), Some(0.1));
        assert_eq!(to("exercise_minutes", 0.5, "hr"), Some(30.0));
        assert_eq!(to("weight", 154.0, "lb"), Some(69.853));
        assert_eq!(to("weight", 11.0, "st"), Some(69.853));
        assert_eq!(to("weight", 70.0, "stone"), None);
        assert_eq!(to("steps", 70.0, ""), None);
    }
}
