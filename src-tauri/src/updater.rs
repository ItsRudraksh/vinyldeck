use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
#[cfg(any(windows, test))]
use serde_json::Value;
#[cfg(any(windows, test))]
use tauri::Url;
use tauri::{AppHandle, Emitter, Manager, State};

pub const UPDATE_STATUS_EVENT: &str = "update-status-changed";

#[cfg(windows)]
const STARTUP_DELAY: Duration = Duration::from_secs(10);
#[cfg(windows)]
const CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
const MANUAL_RETRY_COOLDOWN: Duration = Duration::from_secs(30);
#[cfg(windows)]
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
#[cfg(windows)]
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(120);

const MSG_UNAVAILABLE: &str =
    "Automatic updates are only available in installed Windows release builds.";
#[cfg(windows)]
const MSG_NOT_CONFIGURED: &str = "Automatic updates are not configured for this build.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePhase {
    Unavailable,
    Idle,
    Checking,
    Downloading,
    Ready,
    Installing,
    UpToDate,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub phase: UpdatePhase,
    pub version: Option<String>,
    pub message: Option<String>,
}

impl UpdateStatus {
    fn new(phase: UpdatePhase, version: Option<String>, message: Option<String>) -> Self {
        Self {
            phase,
            version,
            message,
        }
    }
}

trait PendingPackage: Clone {
    fn version(&self) -> &str;
}

#[cfg(windows)]
struct PendingUpdate {
    version: String,
    update: tauri_plugin_updater::Update,
    bytes: Vec<u8>,
}

#[cfg(windows)]
type Pending = std::sync::Arc<PendingUpdate>;

#[cfg(windows)]
impl PendingPackage for Pending {
    fn version(&self) -> &str {
        &self.version
    }
}

#[cfg(not(windows))]
type Pending = std::convert::Infallible;

#[cfg(not(windows))]
impl PendingPackage for std::convert::Infallible {
    fn version(&self) -> &str {
        match *self {}
    }
}

enum Machine<T> {
    Unavailable(String),
    Idle,
    Checking,
    Downloading(String),
    Ready {
        pending: T,
        message: Option<String>,
    },
    Installing {
        pending: T,
        for_quit: bool,
    },
    UpToDate,
    Error {
        version: Option<String>,
        message: String,
    },
    Quitting,
}

enum QuitAction<T> {
    Install(T),
    AlreadyInstalling,
    QuitNow,
}

struct UpdaterCore<T> {
    machine: Machine<T>,
    last_attempt: Option<Instant>,
}

impl<T: PendingPackage> UpdaterCore<T> {
    fn new() -> Self {
        Self {
            machine: Machine::Unavailable(MSG_UNAVAILABLE.to_string()),
            last_attempt: None,
        }
    }

    fn status(&self) -> UpdateStatus {
        match &self.machine {
            Machine::Unavailable(msg) => {
                UpdateStatus::new(UpdatePhase::Unavailable, None, Some(msg.clone()))
            }
            Machine::Idle | Machine::Quitting => UpdateStatus::new(UpdatePhase::Idle, None, None),
            Machine::Checking => UpdateStatus::new(UpdatePhase::Checking, None, None),
            Machine::Downloading(v) => {
                UpdateStatus::new(UpdatePhase::Downloading, Some(v.clone()), None)
            }
            Machine::Ready { pending, message } => UpdateStatus::new(
                UpdatePhase::Ready,
                Some(pending.version().to_string()),
                message.clone(),
            ),
            Machine::Installing { pending, .. } => UpdateStatus::new(
                UpdatePhase::Installing,
                Some(pending.version().to_string()),
                None,
            ),
            Machine::UpToDate => UpdateStatus::new(UpdatePhase::UpToDate, None, None),
            Machine::Error { version, message } => {
                UpdateStatus::new(UpdatePhase::Error, version.clone(), Some(message.clone()))
            }
        }
    }

    #[cfg(any(windows, test))]
    fn is_terminated(&self) -> bool {
        matches!(
            self.machine,
            Machine::Unavailable(_)
                | Machine::Quitting
                | Machine::Installing { for_quit: true, .. }
        )
    }

    #[cfg(any(windows, test))]
    fn set_enabled(&mut self) {
        self.machine = Machine::Idle;
    }

    #[cfg(windows)]
    fn set_unavailable(&mut self, message: impl Into<String>) {
        self.machine = Machine::Unavailable(message.into());
    }

    fn begin_check(&mut self, manual: bool, now: Instant) -> bool {
        match &self.machine {
            Machine::Idle | Machine::UpToDate => {}
            Machine::Error { .. } => {
                if manual {
                    if let Some(last) = self.last_attempt {
                        if now.saturating_duration_since(last) < MANUAL_RETRY_COOLDOWN {
                            return false;
                        }
                    }
                }
            }
            Machine::Unavailable(_)
            | Machine::Checking
            | Machine::Downloading(_)
            | Machine::Ready { .. }
            | Machine::Installing { .. }
            | Machine::Quitting => return false,
        }
        self.last_attempt = Some(now);
        self.machine = Machine::Checking;
        true
    }

    #[cfg(any(windows, test))]
    fn mark_downloading(&mut self, version: String) -> bool {
        if !matches!(self.machine, Machine::Checking) {
            return false;
        }
        self.machine = Machine::Downloading(version);
        true
    }

    #[cfg(any(windows, test))]
    fn finish_up_to_date(&mut self) -> bool {
        if !matches!(self.machine, Machine::Checking) {
            return false;
        }
        self.machine = Machine::UpToDate;
        true
    }

    #[cfg(any(windows, test))]
    fn finish_ready(&mut self, pending: T) -> bool {
        if !matches!(self.machine, Machine::Downloading(_)) {
            return false;
        }
        self.machine = Machine::Ready {
            pending,
            message: None,
        };
        true
    }

    #[cfg(any(windows, test))]
    fn finish_error(&mut self, version: Option<String>, message: String) -> bool {
        if !matches!(self.machine, Machine::Checking | Machine::Downloading(_)) {
            return false;
        }
        self.machine = Machine::Error { version, message };
        true
    }

    fn begin_manual_install(&mut self) -> Option<T> {
        let current = std::mem::replace(&mut self.machine, Machine::Idle);
        match current {
            Machine::Ready { pending, .. } => {
                let worker = pending.clone();
                self.machine = Machine::Installing {
                    pending,
                    for_quit: false,
                };
                Some(worker)
            }
            other => {
                self.machine = other;
                None
            }
        }
    }

    #[cfg(any(windows, test))]
    fn restore_manual_install_error(&mut self, message: String) -> bool {
        let current = std::mem::replace(&mut self.machine, Machine::Idle);
        match current {
            Machine::Installing {
                pending,
                for_quit: false,
            } => {
                // Keep phase "ready" with an error message so the UI still exposes Apply to retry.
                self.machine = Machine::Ready {
                    pending,
                    message: Some(message),
                };
                true
            }
            other => {
                self.machine = other;
                false
            }
        }
    }

    fn begin_quit(&mut self) -> QuitAction<T> {
        let current = std::mem::replace(&mut self.machine, Machine::Quitting);
        match current {
            Machine::Ready { pending, .. } => {
                let worker = pending.clone();
                self.machine = Machine::Installing {
                    pending,
                    for_quit: true,
                };
                QuitAction::Install(worker)
            }
            Machine::Installing { pending, for_quit } => {
                self.machine = Machine::Installing { pending, for_quit };
                QuitAction::AlreadyInstalling
            }
            _ => QuitAction::QuitNow,
        }
    }
}

pub struct UpdaterRuntimeState {
    inner: Mutex<UpdaterCore<Pending>>,
}

impl Default for UpdaterRuntimeState {
    fn default() -> Self {
        Self::new()
    }
}

impl UpdaterRuntimeState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(UpdaterCore::new()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, UpdaterCore<Pending>> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn snapshot(&self) -> UpdateStatus {
        self.lock().status()
    }

    #[cfg(windows)]
    fn transition_and_emit(
        &self,
        app: &AppHandle,
        f: impl FnOnce(&mut UpdaterCore<Pending>) -> bool,
    ) {
        let mut core = self.lock();
        if f(&mut core) {
            emit_status(app, &core.status());
        }
    }
}

#[tauri::command]
pub fn cmd_update_status(state: State<'_, UpdaterRuntimeState>) -> UpdateStatus {
    state.snapshot()
}

#[tauri::command]
pub fn cmd_update_check(app: AppHandle, state: State<'_, UpdaterRuntimeState>) -> UpdateStatus {
    let (started, status) = {
        let mut core = state.lock();
        let started = core.begin_check(true, Instant::now());
        let status = core.status();
        if started {
            emit_status(&app, &status);
        }
        (started, status)
    };
    #[cfg(windows)]
    if started {
        tauri::async_runtime::spawn(async move {
            run_check_and_download(&app).await;
        });
    }
    #[cfg(not(windows))]
    let _ = (app, started);
    status
}

#[tauri::command]
pub fn cmd_update_install(app: AppHandle, state: State<'_, UpdaterRuntimeState>) -> UpdateStatus {
    let (pending, status) = {
        let mut core = state.lock();
        let pending = core.begin_manual_install();
        let status = core.status();
        if pending.is_some() {
            emit_status(&app, &status);
        }
        (pending, status)
    };
    if let Some(pending) = pending {
        #[cfg(windows)]
        spawn_manual_install_worker(app, pending);
        #[cfg(not(windows))]
        match pending {}
    }
    status
}

pub(crate) fn initialize(app: AppHandle) {
    #[cfg(windows)]
    {
        if !is_supported_platform(
            cfg!(windows),
            cfg!(debug_assertions),
            tauri::utils::platform::bundle_type(),
        ) {
            return;
        }

        let state = app.state::<UpdaterRuntimeState>();
        if let Err(reason) = validate_updater_config_json(app.config().plugins.0.get("updater")) {
            eprintln!("[VinylDeck updater] disabled: {reason}");
            state.transition_and_emit(&app, |c| {
                c.set_unavailable(MSG_NOT_CONFIGURED);
                true
            });
            return;
        }

        if let Err(error) = app.plugin(tauri_plugin_updater::Builder::new().build()) {
            eprintln!("[VinylDeck updater] plugin initialization failed: {error}");
            state.transition_and_emit(&app, |c| {
                c.set_unavailable(MSG_NOT_CONFIGURED);
                true
            });
            return;
        }

        state.transition_and_emit(&app, |c| {
            c.set_enabled();
            true
        });
        start_background_scheduler(app);
    }

    #[cfg(not(windows))]
    {
        let _ = app;
    }
}

/// Returns `true` when the updater owns shutdown (staged quit install launched
/// or an install is already in flight); returns `false` to finalize normal quit.
pub(crate) fn try_install_on_quit(app: &AppHandle) -> bool {
    let Some(state) = app.try_state::<UpdaterRuntimeState>() else {
        return false;
    };
    let action = {
        let mut core = state.lock();
        let action = core.begin_quit();
        if matches!(action, QuitAction::Install(_)) {
            emit_status(app, &core.status());
        }
        action
    };

    match action {
        QuitAction::Install(pending) => {
            crate::app_lifecycle::hide_all_windows(app);
            #[cfg(windows)]
            {
                spawn_quit_install_worker(app.clone(), pending);
                true
            }
            #[cfg(not(windows))]
            match pending {}
        }
        QuitAction::AlreadyInstalling => true,
        QuitAction::QuitNow => false,
    }
}

#[cfg(windows)]
fn spawn_quit_install_worker(app: AppHandle, pending: Pending) {
    let version = pending.version.clone();
    let worker_app = app.clone();
    if let Err(error) = std::thread::Builder::new()
        .name("vinyldeck-updater-quit".to_string())
        .spawn(move || {
            // On success, ShellExecuteW succeeds and tauri-plugin-updater calls std::process::exit(0).
            if let Err(error) = pending
                .update
                .clone()
                .restart_after_install(false)
                .install(&pending.bytes)
            {
                eprintln!("[VinylDeck updater] quit install failed for {version}: {error}");
                fallback_finish_quit(worker_app);
            }
        })
    {
        eprintln!("[VinylDeck updater] failed to spawn quit install worker: {error}");
        fallback_finish_quit(app);
    }
}

#[cfg(windows)]
fn fallback_finish_quit(app: AppHandle) {
    let app_for_main = app.clone();
    if app
        .run_on_main_thread(move || crate::app_lifecycle::finish_quit(&app_for_main))
        .is_err()
    {
        app.exit(0);
    }
}

#[cfg(windows)]
fn spawn_manual_install_worker(app: AppHandle, pending: Pending) {
    let worker_app = app.clone();
    if let Err(error) = std::thread::Builder::new()
        .name("vinyldeck-updater-install".to_string())
        .spawn(move || {
            if let Err(error) = pending
                .update
                .clone()
                .restart_after_install(true)
                .install(&pending.bytes)
            {
                eprintln!(
                    "[VinylDeck updater] manual install failed for {}: {error}",
                    pending.version
                );
                let message = friendly_install_error(&error.to_string()).to_string();
                worker_app
                    .state::<UpdaterRuntimeState>()
                    .transition_and_emit(&worker_app, |c| c.restore_manual_install_error(message));
            }
        })
    {
        eprintln!("[VinylDeck updater] failed to spawn manual install worker: {error}");
        app.state::<UpdaterRuntimeState>()
            .transition_and_emit(&app, |c| {
                c.restore_manual_install_error("Could not start the update installer.".to_string())
            });
    }
}

fn emit_status(app: &AppHandle, status: &UpdateStatus) {
    if let Err(error) = app.emit(UPDATE_STATUS_EVENT, status) {
        eprintln!("[VinylDeck updater] failed to emit {UPDATE_STATUS_EVENT}: {error}");
    }
}

#[cfg(any(windows, test))]
fn is_supported_platform(
    is_windows: bool,
    is_debug: bool,
    bundle: Option<tauri::utils::config::BundleType>,
) -> bool {
    use tauri::utils::config::BundleType;

    is_windows && !is_debug && matches!(bundle, Some(BundleType::Msi | BundleType::Nsis))
}

#[cfg(any(windows, test))]
fn validate_updater_config_json(config: Option<&Value>) -> Result<(), &'static str> {
    let Some(obj) = config.and_then(Value::as_object) else {
        return Err("missing plugins.updater configuration");
    };

    for flag in [
        "dangerousInsecureTransportProtocol",
        "dangerous-insecure-transport-protocol",
        "dangerousAcceptInvalidCerts",
        "dangerous-accept-invalid-certs",
        "dangerousAcceptInvalidHostnames",
        "dangerous-accept-invalid-hostnames",
    ] {
        if obj.get(flag).and_then(Value::as_bool) == Some(true) {
            return Err("unsafe updater TLS/transport flag is enabled");
        }
    }

    if obj
        .get("pubkey")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default()
        .is_empty()
    {
        return Err("missing updater signing public key");
    }

    let Some(endpoints) = obj.get("endpoints").and_then(Value::as_array) else {
        return Err("missing updater endpoints");
    };
    if endpoints.is_empty() {
        return Err("empty updater endpoints");
    }

    for endpoint in endpoints {
        let Some(raw) = endpoint.as_str() else {
            return Err("updater endpoint must be a string");
        };
        if !is_https_url(raw) {
            return Err("updater endpoint must use HTTPS");
        }
    }

    Ok(())
}

#[cfg(any(windows, test))]
fn is_https_url(raw: &str) -> bool {
    Url::parse(raw)
        .map(|url| url.scheme() == "https" && url.host_str().is_some())
        .unwrap_or(false)
}

#[cfg(windows)]
fn start_background_scheduler(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(STARTUP_DELAY).await;
        loop {
            let outcome = {
                let state = app.state::<UpdaterRuntimeState>();
                let mut core = state.lock();
                if core.is_terminated() {
                    None
                } else if core.begin_check(false, Instant::now()) {
                    emit_status(&app, &core.status());
                    Some(true)
                } else {
                    Some(false)
                }
            };
            match outcome {
                None => break,
                Some(true) => run_check_and_download(&app).await,
                Some(false) => {}
            }
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
}

#[cfg(windows)]
async fn run_check_and_download(app: &AppHandle) {
    use tauri_plugin_updater::UpdaterExt;

    let state = app.state::<UpdaterRuntimeState>();
    let updater = match app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        // Override default cleanup_before_exit() hook so a ShellExecuteW failure does not
        // destroy the live tray icon, clear window resources, or hide windows while still running.
        .on_before_exit(|| {})
        .version_comparator(|current, release| {
            release.version.pre.is_empty() && release.version > current
        })
        .build()
    {
        Ok(updater) => updater,
        Err(error) => {
            eprintln!("[VinylDeck updater] failed to build updater: {error}");
            let msg = friendly_check_error(&error).to_string();
            state.transition_and_emit(app, |c| c.finish_error(None, msg));
            return;
        }
    };

    let mut update = match tokio::time::timeout(CHECK_TIMEOUT, updater.check()).await {
        Ok(Ok(Some(update))) => update,
        Ok(Ok(None)) => {
            state.transition_and_emit(app, |c| c.finish_up_to_date());
            return;
        }
        Ok(Err(error)) => {
            eprintln!("[VinylDeck updater] check failed: {error}");
            let msg = friendly_check_error(&error).to_string();
            state.transition_and_emit(app, |c| c.finish_error(None, msg));
            return;
        }
        Err(_) => {
            eprintln!("[VinylDeck updater] check timed out");
            state.transition_and_emit(app, |c| {
                c.finish_error(
                    None,
                    "Update check timed out. Will retry automatically.".to_string(),
                )
            });
            return;
        }
    };

    if update.download_url.scheme() != "https" || update.download_url.host_str().is_none() {
        eprintln!("[VinylDeck updater] rejected non-HTTPS download URL");
        let version = update.version.clone();
        state.transition_and_emit(app, |c| {
            c.finish_error(Some(version), "Update download must use HTTPS.".to_string())
        });
        return;
    }

    // Updater::check() leaves Update::timeout as None; set a bounded timeout explicitly.
    update.timeout = Some(DOWNLOAD_TIMEOUT);

    let version = update.version.clone();
    state.transition_and_emit(app, |c| c.mark_downloading(version.clone()));

    match tokio::time::timeout(DOWNLOAD_TIMEOUT, update.download(|_, _| {}, || {})).await {
        Ok(Ok(bytes)) => {
            let pending = std::sync::Arc::new(PendingUpdate {
                version,
                update,
                bytes,
            });
            state.transition_and_emit(app, |c| c.finish_ready(pending));
        }
        Ok(Err(error)) => {
            eprintln!("[VinylDeck updater] download failed for {version}: {error}");
            let msg = friendly_download_error(&error.to_string()).to_string();
            state.transition_and_emit(app, |c| c.finish_error(Some(version), msg));
        }
        Err(_) => {
            eprintln!("[VinylDeck updater] download timed out for {version}");
            state.transition_and_emit(app, |c| {
                c.finish_error(
                    Some(version),
                    "Update download timed out. Will retry automatically.".to_string(),
                )
            });
        }
    }
}

#[cfg(windows)]
fn friendly_check_error(error: &tauri_plugin_updater::Error) -> &'static str {
    use tauri_plugin_updater::Error;
    match error {
        Error::InsecureTransportProtocol => "Update endpoint must use HTTPS.",
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) => {
            "No matching update package found for this Windows installer."
        }
        Error::Reqwest(error) if error.is_timeout() => {
            "Update check timed out. Will retry automatically."
        }
        _ => "Unable to check for updates right now.",
    }
}

#[cfg(any(windows, test))]
fn friendly_download_error(raw: &str) -> &'static str {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("signature") || lower.contains("minisign") || lower.contains("base64") {
        "Update signature verification failed."
    } else if lower.contains("format") || lower.contains("archive") {
        "Downloaded update package format is invalid."
    } else if lower.contains("timeout") || lower.contains("timed out") {
        "Update download timed out. Will retry automatically."
    } else {
        "Unable to download the update right now."
    }
}

#[cfg(any(windows, test))]
fn friendly_install_error(raw: &str) -> &'static str {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("format") || lower.contains("archive") || lower.contains("binary") {
        "Downloaded update package format is invalid."
    } else if lower.contains("denied") || lower.contains("cancel") {
        "Update installation was cancelled or denied."
    } else {
        "Could not launch the update installer."
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tauri::utils::config::BundleType;

    #[derive(Clone, Debug, PartialEq, Eq)]
    struct TestPending(&'static str);

    impl PendingPackage for TestPending {
        fn version(&self) -> &str {
            self.0
        }
    }

    #[test]
    fn status_serializes_with_expected_contract_shape() {
        let cases = [
            (UpdatePhase::Unavailable, "unavailable"),
            (UpdatePhase::Idle, "idle"),
            (UpdatePhase::Checking, "checking"),
            (UpdatePhase::Downloading, "downloading"),
            (UpdatePhase::Ready, "ready"),
            (UpdatePhase::Installing, "installing"),
            (UpdatePhase::UpToDate, "up_to_date"),
            (UpdatePhase::Error, "error"),
        ];
        for (phase, expected) in cases {
            let value =
                serde_json::to_value(UpdateStatus::new(phase, Some("2.6.0".to_string()), None))
                    .expect("status should serialize");
            assert_eq!(value["phase"], expected);
            assert_eq!(value["version"], "2.6.0");
            assert!(value["message"].is_null());
        }
    }

    #[test]
    fn support_and_config_gates_enforce_release_https_signed_and_safe_tls() {
        assert!(is_supported_platform(true, false, Some(BundleType::Msi)));
        assert!(is_supported_platform(true, false, Some(BundleType::Nsis)));
        assert!(!is_supported_platform(true, true, Some(BundleType::Msi)));
        assert!(!is_supported_platform(false, false, Some(BundleType::Nsis)));
        assert!(!is_supported_platform(true, false, None));
        assert!(!is_supported_platform(true, false, Some(BundleType::Deb)));

        assert!(validate_updater_config_json(None).is_err());
        assert!(validate_updater_config_json(Some(&json!({
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6",
            "endpoints": ["http://example.com/latest.json"]
        })))
        .is_err());
        assert!(validate_updater_config_json(Some(&json!({
            "pubkey": "   ",
            "endpoints": ["https://example.com/latest.json"]
        })))
        .is_err());
        assert!(validate_updater_config_json(Some(&json!({
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6",
            "endpoints": ["https://example.com/latest.json"],
            "dangerousAcceptInvalidCerts": true
        })))
        .is_err());
        assert!(validate_updater_config_json(Some(&json!({
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6",
            "endpoints": ["https://github.com/org/repo/releases/latest/download/latest.json"]
        })))
        .is_ok());
    }

    #[test]
    fn state_machine_prevents_duplicates_and_keeps_ready_on_manual_install_failure() {
        let mut core = UpdaterCore::<TestPending>::new();
        let t0 = Instant::now();

        assert!(!core.begin_check(true, t0));
        core.set_enabled();
        assert!(core.begin_check(true, t0));
        assert!(!core.begin_check(true, t0 + Duration::from_secs(1)));

        assert!(core.finish_error(None, "Unable to check for updates right now.".to_string()));
        assert_eq!(core.status().phase, UpdatePhase::Error);
        assert!(!core.begin_check(true, t0 + Duration::from_secs(5)));
        assert!(core.begin_check(true, t0 + MANUAL_RETRY_COOLDOWN));

        assert!(core.mark_downloading("2.6.1".to_string()));
        assert!(core.finish_ready(TestPending("2.6.1")));
        assert!(!core.begin_check(true, t0 + Duration::from_secs(120)));

        let first = core.begin_manual_install().expect("first install starts");
        assert_eq!(first, TestPending("2.6.1"));
        assert!(core.begin_manual_install().is_none());
        assert!(!core.is_terminated());
        assert!(matches!(core.begin_quit(), QuitAction::AlreadyInstalling));

        let err_msg = "Update installation was cancelled or denied.".to_string();
        assert!(core.restore_manual_install_error(err_msg.clone()));
        let status = core.status();
        assert_eq!(status.phase, UpdatePhase::Ready);
        assert_eq!(status.version.as_deref(), Some("2.6.1"));
        assert_eq!(status.message.as_deref(), Some(err_msg.as_str()));

        let retry = core
            .begin_manual_install()
            .expect("retry reuses same package");
        assert_eq!(retry, TestPending("2.6.1"));
    }

    #[test]
    fn quit_finalizes_without_installing_while_downloading_or_checking() {
        let mut core = UpdaterCore::<TestPending>::new();
        core.set_enabled();
        assert!(core.begin_check(false, Instant::now()));
        assert!(core.mark_downloading("2.6.1".to_string()));
        assert!(matches!(core.begin_quit(), QuitAction::QuitNow));
        assert!(core.is_terminated());

        // Late download completion after quit finalized must be ignored.
        assert!(!core.finish_ready(TestPending("2.6.1")));
        assert!(!core.finish_error(Some("2.6.1".to_string()), "late error".to_string()));
        assert!(!core.begin_check(true, Instant::now() + Duration::from_secs(60)));
        assert!(matches!(core.begin_quit(), QuitAction::QuitNow));
        assert!(core.is_terminated());
    }

    #[test]
    fn quit_installs_only_when_ready_and_blocks_duplicate_quit_install() {
        let mut core = UpdaterCore::<TestPending>::new();
        core.set_enabled();
        assert!(core.begin_check(false, Instant::now()));
        assert!(core.mark_downloading("2.6.1".to_string()));
        assert!(core.finish_ready(TestPending("2.6.1")));

        assert!(matches!(
            core.begin_quit(),
            QuitAction::Install(TestPending("2.6.1"))
        ));
        assert_eq!(core.status().phase, UpdatePhase::Installing);
        assert!(core.is_terminated());
        assert!(matches!(core.begin_quit(), QuitAction::AlreadyInstalling));
    }

    #[test]
    #[cfg(windows)]
    fn error_messages_are_conservative() {
        use tauri_plugin_updater::Error;
        assert_eq!(
            friendly_check_error(&Error::InsecureTransportProtocol),
            "Update endpoint must use HTTPS."
        );
        assert_eq!(
            friendly_check_error(&Error::TargetNotFound("windows".into())),
            "No matching update package found for this Windows installer."
        );
        assert_eq!(
            friendly_download_error("minisign signature invalid for abcdef"),
            "Update signature verification failed."
        );
        assert_eq!(
            friendly_install_error("Access denied by user"),
            "Update installation was cancelled or denied."
        );
    }
}
