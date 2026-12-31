import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export const UPDATE_STATUS_EVENT = "update-status-changed";
export const UPDATE_STATUS_COMMAND = "cmd_update_status";
export const UPDATE_CHECK_COMMAND = "cmd_update_check";
export const UPDATE_INSTALL_COMMAND = "cmd_update_install";
export const GITHUB_RELEASES_URL =
  "https://github.com/ItsRudraksh/vinyldeck/releases/latest";

export const UPDATE_PHASES = [
  "unavailable",
  "idle",
  "checking",
  "downloading",
  "ready",
  "installing",
  "up_to_date",
  "error",
] as const;

export type UpdatePhase = (typeof UPDATE_PHASES)[number];

export interface UpdateStatus {
  phase: UpdatePhase;
  version?: string | null;
  message?: string | null;
}

export const UNAVAILABLE_UPDATE_STATUS: UpdateStatus = {
  phase: "unavailable",
  version: null,
  message: null,
};

function isUpdatePhase(value: unknown): value is UpdatePhase {
  return (
    typeof value === "string" &&
    UPDATE_PHASES.includes(value as UpdatePhase)
  );
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeUpdateStatus(value: unknown): UpdateStatus {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return UNAVAILABLE_UPDATE_STATUS;
  }

  const raw = value as Record<string, unknown>;
  if (!isUpdatePhase(raw.phase)) {
    return UNAVAILABLE_UPDATE_STATUS;
  }

  return {
    phase: raw.phase,
    version: readOptionalString(raw.version),
    message: readOptionalString(raw.message),
  };
}

export function isUpdateBusy(status: UpdateStatus): boolean {
  return (
    status.phase === "checking" ||
    status.phase === "downloading" ||
    status.phase === "installing"
  );
}

export function getUpdateStatusText(status: UpdateStatus): string {
  const version = readOptionalString(status.version);
  const message = readOptionalString(status.message);

  switch (status.phase) {
    case "unavailable":
      return message ?? "Updates unavailable in this build.";
    case "idle":
      return message ?? "Ready to check for updates.";
    case "checking":
      return "Checking for updates...";
    case "downloading":
      return version
        ? `Downloading ${version} in the background...`
        : "Downloading update in the background...";
    case "ready":
      if (message) return message;
      return version
        ? `Update ${version} is ready to apply.`
        : "An update is ready to apply.";
    case "installing":
      return version
        ? `Installing ${version}...`
        : "Installing update...";
    case "up_to_date":
      return version ? `Up to date (${version}).` : "You are up to date.";
    case "error":
      return message ?? "Could not check for updates.";
  }
}

export async function fetchUpdateStatus(): Promise<UpdateStatus> {
  if (!isTauri()) return UNAVAILABLE_UPDATE_STATUS;

  try {
    return normalizeUpdateStatus(
      await invoke<unknown>(UPDATE_STATUS_COMMAND),
    );
  } catch (error) {
    console.warn("[Updater] Status query failed:", error);
    return UNAVAILABLE_UPDATE_STATUS;
  }
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!isTauri()) return UNAVAILABLE_UPDATE_STATUS;

  try {
    return normalizeUpdateStatus(
      await invoke<unknown>(UPDATE_CHECK_COMMAND),
    );
  } catch (error) {
    console.warn("[Updater] Update check failed:", error);
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message.trim()
        : "Could not check for updates.";
    return {
      phase: "error",
      version: null,
      message,
    };
  }
}

export async function installUpdate(): Promise<UpdateStatus> {
  if (!isTauri()) return UNAVAILABLE_UPDATE_STATUS;

  try {
    return normalizeUpdateStatus(
      await invoke<unknown>(UPDATE_INSTALL_COMMAND),
    );
  } catch (error) {
    console.warn("[Updater] Update install failed:", error);
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message.trim()
        : "Could not install update.";
    return {
      phase: "error",
      version: null,
      message,
    };
  }
}

export async function subscribeToUpdateStatus(
  callback: (status: UpdateStatus) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {};

  return listen<unknown>(UPDATE_STATUS_EVENT, ({ payload }) => {
    callback(normalizeUpdateStatus(payload));
  });
}

export interface UpdateStatusSubscriptionDeps {
  subscribe: (callback: (status: UpdateStatus) => void) => Promise<() => void>;
  fetchSnapshot: () => Promise<UpdateStatus>;
}

/**
 * Subscribes to live update events before requesting the initial snapshot.
 * If a live event arrives first, the older snapshot is discarded to avoid
 * out-of-order state overwrites. Disposes cleanly even if unmounted mid-setup.
 */
export function connectUpdateStatus(
  onStatus: (status: UpdateStatus) => void,
  onEvent?: () => void,
  deps: UpdateStatusSubscriptionDeps = {
    subscribe: subscribeToUpdateStatus,
    fetchSnapshot: fetchUpdateStatus,
  },
): () => void {
  let disposed = false;
  let eventReceived = false;
  let unlisten: (() => void) | null = null;

  void (async () => {
    try {
      const cleanup = await deps.subscribe((status) => {
        if (disposed) return;
        eventReceived = true;
        onEvent?.();
        onStatus(status);
      });

      if (disposed) {
        cleanup();
        return;
      }

      unlisten = cleanup;
    } catch (error) {
      console.warn("[Updater] Event subscription failed:", error);
    }

    if (disposed) return;

    const snapshot = await deps.fetchSnapshot();
    if (!disposed && !eventReceived) {
      onStatus(snapshot);
    }
  })();

  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}
