//! Startup timing, for measuring how long the first document takes to appear.
//!
//! Off unless the program is started with `HEROMD_TIMING=1`. The clock starts
//! when the shell starts running (the time the system spends before that is a
//! few milliseconds and is not counted). The window reports once its first
//! content is on screen, and the elapsed time is printed to standard error and
//! appended to `heromd-timing.log` in the temporary folder, because a release
//! build has no console to print to.

use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Whether the environment value asks for timing.
pub fn enabled(value: Option<&str>) -> bool {
    value == Some("1")
}

/// Script that tells a window timing is on; nothing when it is off, so that
/// the window sends no report at all.
pub fn window_script(enabled: bool) -> Option<&'static str> {
    enabled.then_some("window.__HEROMD_TIMING__ = true;")
}

/// The line printed for an elapsed time.
pub fn marker(elapsed: Duration) -> String {
    format!("heromd-timing first-content-ms={}", elapsed.as_millis())
}

pub struct Timing {
    start: Instant,
    enabled: bool,
    reported: AtomicBool,
}

impl Timing {
    pub fn new(start: Instant, enabled: bool) -> Self {
        Self {
            start,
            enabled,
            reported: AtomicBool::new(false),
        }
    }

    /// Starts the clock now, reading `HEROMD_TIMING` from the environment.
    pub fn from_env() -> Self {
        let value = std::env::var("HEROMD_TIMING").ok();
        Self::new(Instant::now(), enabled(value.as_deref()))
    }

    pub fn is_on(&self) -> bool {
        self.enabled
    }

    /// The marker for the first report only, and only when timing is on.
    pub fn first_content(&self, now: Instant) -> Option<String> {
        if !self.enabled || self.reported.swap(true, Ordering::SeqCst) {
            return None;
        }
        Some(marker(now.duration_since(self.start)))
    }

    /// Records the marker where a measuring script can read it.
    pub fn record(&self, line: &str) {
        eprintln!("{line}");
        let path = std::env::temp_dir().join("heromd-timing.log");
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
        {
            let _ = writeln!(file, "{line}");
        }
    }
}

/// The window tells the shell that its first content has been painted.
#[tauri::command]
pub fn report_first_content(timing: tauri::State<'_, Timing>) {
    if let Some(line) = timing.first_content(Instant::now()) {
        timing.record(&line);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_value_one_turns_timing_on() {
        assert!(enabled(Some("1")));
        assert!(!enabled(Some("0")));
        assert!(!enabled(Some("true")));
        assert!(!enabled(None));
    }

    #[test]
    fn windows_are_told_about_timing_only_when_it_is_on() {
        assert_eq!(
            window_script(true),
            Some("window.__HEROMD_TIMING__ = true;")
        );
        assert_eq!(window_script(false), None);
    }

    #[test]
    fn the_marker_carries_whole_milliseconds() {
        assert_eq!(
            marker(Duration::from_micros(412_900)),
            "heromd-timing first-content-ms=412"
        );
    }

    #[test]
    fn the_first_report_is_measured_from_the_start_and_later_ones_are_ignored() {
        let start = Instant::now();
        let timing = Timing::new(start, true);
        let line = timing.first_content(start + Duration::from_millis(350));
        assert_eq!(line.as_deref(), Some("heromd-timing first-content-ms=350"));
        assert_eq!(timing.first_content(start + Duration::from_millis(900)), None);
    }

    #[test]
    fn nothing_is_reported_when_timing_is_off() {
        let start = Instant::now();
        let timing = Timing::new(start, false);
        assert_eq!(timing.first_content(start + Duration::from_millis(350)), None);
    }
}
