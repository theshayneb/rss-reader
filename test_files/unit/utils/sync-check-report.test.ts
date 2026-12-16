import { describe, expect, it } from "vitest";
import {
  formatSyncCheckReport,
  type SyncCheckInput,
} from "../../../src/utils/sync-check-report";

function input(
  userState: Partial<SyncCheckInput["userState"]> = {},
  overrides: Partial<SyncCheckInput> = {},
): SyncCheckInput {
  return {
    version: "2.7.12",
    isMobile: false,
    storageMode: "vault-shards-v2",
    storageFolder: "Utilities/RSS Reader/feeds",
    feedCount: 4,
    unloadedFeedCount: 0,
    checkedAt: new Date(0),
    userState: {
      path: "Utilities/RSS Reader/user-state.json",
      status: "ok",
      modifiedAt: 0,
      entryCount: 10,
      readEntryCount: 10,
      entriesForUnknownFeeds: 0,
      loadedItemCount: 20,
      unreadItemCount: 0,
      unreadButReadOnDisk: 0,
      unreadWithNoEntryOnDisk: 0,
      unreadAndUnreadOnDisk: 0,
      unreadFoundUnderOtherFeedId: 0,
      samplesWithNoEntry: [],
      sourceFiles: [],
      readThroughFeedCount: 0,
      ...userState,
    },
    ...overrides,
  };
}

describe("formatSyncCheckReport()", () => {
  it("lists each device's file it read", () => {
    const report = formatSyncCheckReport(
      input({
        sourceFiles: [
          { path: "Utilities/RSS Reader/user-state.json", modifiedAt: 0, entryCount: 5000, isOwn: false },
          { path: "Utilities/RSS Reader/user-state.desktop-a.json", modifiedAt: 0, entryCount: 5500, isOwn: true },
          { path: "Utilities/RSS Reader/user-state.mobile-b.json", modifiedAt: 0, entryCount: 0, isOwn: false, unreadable: true },
        ],
      }),
    );
    expect(report).toContain("  user-state.desktop-a.json (this device): 5500 entries");
    expect(report).toContain("  user-state.mobile-b.json: UNREADABLE, skipped");
  });

  it("says read state matches when nothing is off", () => {
    expect(formatSyncCheckReport(input())).toContain(
      "Read state on this device matches the file.",
    );
  });

  it("tells the user to reload when the file has read marks not on screen", () => {
    const report = formatSyncCheckReport(input({ unreadButReadOnDisk: 300 }));
    expect(report).toContain("Unread here but read in the file: 300");
    expect(report).toContain('Tap "Reload from disk"');
  });

  it("explains when this device has no read state note yet", () => {
    expect(
      formatSyncCheckReport(input({ status: "missing", modifiedAt: null })),
    ).toContain("There's no read state note on this device yet");
  });

  it("says when no other device's note has arrived", () => {
    const report = formatSyncCheckReport(
      input({
        sourceFiles: [
          { path: "Utilities/RSS Reader/Read state (desktop-a).md", modifiedAt: 0, entryCount: 50, isOwn: true },
          { path: "Utilities/RSS Reader/user-state.mobile-b.json", modifiedAt: 0, entryCount: 40, isOwn: false },
        ],
      }),
    );
    expect(report).toContain("No other device's");
  });

  it("does not warn once another device's note is here", () => {
    const report = formatSyncCheckReport(
      input({
        sourceFiles: [
          { path: "Utilities/RSS Reader/Read state (desktop-a).md", modifiedAt: 0, entryCount: 50, isOwn: true },
          { path: "Utilities/RSS Reader/Read state (mobile-b).md", modifiedAt: 0, entryCount: 40, isOwn: false },
        ],
      }),
    );
    expect(report).not.toContain("No other device's");
    expect(report).toContain("Read state on this device matches the file.");
  });

  it("flags articles the file holds under another feed ID", () => {
    const report = formatSyncCheckReport(
      input({
        unreadWithNoEntryOnDisk: 300,
        unreadFoundUnderOtherFeedId: 280,
        samplesWithNoEntry: ["r/WearOS | feed-1:t3_abc"],
      }),
    );
    expect(report).toContain("280 unread articles are in the file under a different feed ID");
    expect(report).toContain("  r/WearOS | feed-1:t3_abc");
  });

  it("flags articles the file records as unread", () => {
    expect(
      formatSyncCheckReport(input({ unreadAndUnreadOnDisk: 40 })),
    ).toContain("40 unread articles are also unread in the file");
  });

  it("flags feeds with different IDs on the two devices", () => {
    expect(
      formatSyncCheckReport(
        input({ entriesForUnknownFeeds: 120, unreadWithNoEntryOnDisk: 300 }),
      ),
    ).toContain("different IDs");
  });

  it("flags unread articles the other device never recorded", () => {
    expect(
      formatSyncCheckReport(input({ unreadWithNoEntryOnDisk: 300 })),
    ).toContain("300 unread articles aren't in the file at all");
  });

  it("says when a background-tasks device hasn't refreshed for hours", () => {
    const report = formatSyncCheckReport(
      input(
        {},
        {
          checkedAt: new Date("2026-12-16T21:00:00Z"),
          backgroundTasks: true,
          syncSettled: false,
          lastRefreshAt: Date.parse("2026-12-15T09:00:00Z"),
        },
      ),
    );
    expect(report).toContain("Background tasks on this device: on (waiting for Sync to settle)");
    expect(report).toContain("hasn't refreshed in over 6 hours");
  });

  it("does not flag a phone, which only refreshes by hand", () => {
    const report = formatSyncCheckReport(
      input({}, { backgroundTasks: false, lastRefreshAt: null }),
    );
    expect(report).toContain("Background tasks on this device: off");
    expect(report).not.toContain("hasn't refreshed");
  });
});
