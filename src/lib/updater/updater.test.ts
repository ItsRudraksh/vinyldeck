import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, isTauriMock, listenMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(() => false),
  listenMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  isTauri: isTauriMock,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

import {
  UPDATE_CHECK_COMMAND,
  UPDATE_INSTALL_COMMAND,
  UPDATE_PHASES,
  UPDATE_STATUS_COMMAND,
  UPDATE_STATUS_EVENT,
  UNAVAILABLE_UPDATE_STATUS,
  checkForUpdates,
  connectUpdateStatus,
  fetchUpdateStatus,
  getUpdateStatusText,
  installUpdate,
  isUpdateBusy,
  normalizeUpdateStatus,
  subscribeToUpdateStatus,
} from "./index";
import type { UpdateStatus } from "./index";

describe("updater helpers", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    isTauriMock.mockReset();
    isTauriMock.mockReturnValue(false);
    listenMock.mockReset();
  });

  it("normalizes all supported update phases and trims optional fields", () => {
    for (const phase of UPDATE_PHASES) {
      expect(
        normalizeUpdateStatus({
          phase,
          version: " 2.6.0 ",
          message: "  details  ",
        }),
      ).toEqual({
        phase,
        version: "2.6.0",
        message: "details",
      });
    }

    expect(normalizeUpdateStatus(null)).toEqual(UNAVAILABLE_UPDATE_STATUS);
    expect(normalizeUpdateStatus({ phase: "unknown" })).toEqual(
      UNAVAILABLE_UPDATE_STATUS,
    );
    expect(
      normalizeUpdateStatus({ phase: "idle", version: "   ", message: "" }),
    ).toEqual({
      phase: "idle",
      version: null,
      message: null,
    });
  });

  it("reports busy state and concise status copy", () => {
    expect(isUpdateBusy({ phase: "checking" })).toBe(true);
    expect(isUpdateBusy({ phase: "downloading" })).toBe(true);
    expect(isUpdateBusy({ phase: "installing" })).toBe(true);
    expect(isUpdateBusy({ phase: "ready" })).toBe(false);
    expect(isUpdateBusy({ phase: "unavailable" })).toBe(false);

    expect(getUpdateStatusText({ phase: "ready", version: "2.6.0" })).toContain(
      "2.6.0",
    );
    expect(
      getUpdateStatusText({ phase: "up_to_date", version: "2.6.0" }),
    ).toBe("Up to date (2.6.0).");
    expect(getUpdateStatusText({ phase: "unavailable" })).toBe(
      "Updates unavailable in this build.",
    );
  });

  it("gracefully falls back to unavailable outside Tauri", async () => {
    expect(await fetchUpdateStatus()).toEqual(UNAVAILABLE_UPDATE_STATUS);
    expect(await checkForUpdates()).toEqual(UNAVAILABLE_UPDATE_STATUS);
    expect(await installUpdate()).toEqual(UNAVAILABLE_UPDATE_STATUS);
    const unlisten = await subscribeToUpdateStatus(() => {});
    expect(typeof unlisten).toBe("function");
    expect(invokeMock).not.toHaveBeenCalled();
    expect(listenMock).not.toHaveBeenCalled();
  });

  it("invokes expected no-arg Tauri commands and listens on update-status-changed", async () => {
    isTauriMock.mockReturnValue(true);
    invokeMock.mockResolvedValue({ phase: "up_to_date", version: "2.6.0" });
    listenMock.mockImplementation(async (_event, handler) => {
      handler({ payload: { phase: "ready", version: "2.6.1" } });
      return () => {};
    });

    expect(await fetchUpdateStatus()).toEqual({
      phase: "up_to_date",
      version: "2.6.0",
      message: null,
    });
    expect(invokeMock).toHaveBeenCalledWith(UPDATE_STATUS_COMMAND);

    await checkForUpdates();
    expect(invokeMock).toHaveBeenCalledWith(UPDATE_CHECK_COMMAND);

    await installUpdate();
    expect(invokeMock).toHaveBeenCalledWith(UPDATE_INSTALL_COMMAND);

    const seen: UpdateStatus[] = [];
    await subscribeToUpdateStatus((status) => seen.push(status));
    expect(listenMock).toHaveBeenCalledWith(
      UPDATE_STATUS_EVENT,
      expect.any(Function),
    );
    expect(seen).toEqual([
      { phase: "ready", version: "2.6.1", message: null },
    ]);
  });

  it("returns error status when check or install fails", async () => {
    isTauriMock.mockReturnValue(true);
    invokeMock.mockRejectedValueOnce(new Error("network offline"));
    expect(await checkForUpdates()).toEqual({
      phase: "error",
      version: null,
      message: "network offline",
    });

    invokeMock.mockRejectedValueOnce(new Error("install failed"));
    expect(await installUpdate()).toEqual({
      phase: "error",
      version: null,
      message: "install failed",
    });
  });

  it("subscribes before snapshot and ignores stale snapshot after live event", async () => {
    const order: string[] = [];
    let emit: ((status: UpdateStatus) => void) | null = null;
    let resolveSnapshot: ((status: UpdateStatus) => void) | null = null;
    const unlisten = vi.fn();

    const received: UpdateStatus[] = [];
    const onEvent = vi.fn();

    const dispose = connectUpdateStatus(
      (status) => received.push(status),
      onEvent,
      {
        subscribe: async (cb) => {
          order.push("subscribe");
          emit = cb;
          return unlisten;
        },
        fetchSnapshot: () => {
          order.push("snapshot");
          return new Promise<UpdateStatus>((resolve) => {
            resolveSnapshot = resolve;
          });
        },
      },
    );

    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(["subscribe", "snapshot"]);

    emit!({ phase: "downloading", version: "2.6.1" });
    resolveSnapshot!({ phase: "idle" });
    await Promise.resolve();
    await Promise.resolve();

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(received).toEqual([{ phase: "downloading", version: "2.6.1" }]);

    dispose();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("cleans up listener if disposed before subscribe resolves", async () => {
    let resolveSubscribe: ((cleanup: () => void) => void) | null = null;
    const unlisten = vi.fn();
    const fetchSnapshot = vi.fn(async () => ({ phase: "idle" as const }));

    const dispose = connectUpdateStatus(() => {}, undefined, {
      subscribe: () =>
        new Promise<() => void>((resolve) => {
          resolveSubscribe = resolve;
        }),
      fetchSnapshot,
    });

    dispose();
    resolveSubscribe!(unlisten);
    await Promise.resolve();
    await Promise.resolve();

    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });
});
