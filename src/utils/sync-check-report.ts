import type { UserStateDiskReport } from "../services/feed-storage-repository";

export interface SyncCheckInput {
  version: string;
  isMobile: boolean;
  storageMode: string;
  storageFolder: string;
  feedCount: number;
  unloadedFeedCount: number;
  userState: UserStateDiskReport;
  checkedAt: Date;
  /** Whether this device refreshes on its own. */
  backgroundTasks?: boolean;
  /** Whether Obsidian Sync looks caught up, which automatic refreshes wait for. */
  syncSettled?: boolean;
  /** When this device last finished refreshing every feed. */
  lastRefreshAt?: number | null;
}

/**
 * Plain-text sync check, to compare between devices: what this device shows
 * against the article state file Obsidian Sync carries, and what that
 * suggests.
 */
export function formatSyncCheckReport(input: SyncCheckInput): string {
  const state = input.userState;
  const fileLine =
    state.status === "ok"
      ? "found"
      : state.status === "missing"
        ? "MISSING"
        : "UNREADABLE";
  const lines = [
    "RSS Reader sync check",
    `Version: ${input.version} (${input.isMobile ? "mobile" : "desktop"})`,
    `Checked: ${input.checkedAt.toLocaleString()}`,
    `Storage mode: ${input.storageMode}`,
    ...(input.backgroundTasks === undefined
      ? []
      : [
          `Background tasks on this device: ${input.backgroundTasks ? "on" : "off"}${
            input.backgroundTasks
              ? input.syncSettled
                ? " (Sync caught up, refreshing)"
                : " (waiting for Sync to settle)"
              : ""
          }`,
          `Last full refresh here: ${
            input.lastRefreshAt
              ? new Date(input.lastRefreshAt).toLocaleString()
              : "never"
          }`,
        ]),
    `Feeds folder: ${input.storageFolder}`,
    `Article state file: ${state.path} (${fileLine})`,
    `File last changed: ${
      state.modifiedAt ? new Date(state.modifiedAt).toLocaleString() : "n/a"
    }`,
    ...(state.sourceFiles.length > 0
      ? [
          "Files read:",
          ...state.sourceFiles.map(
            (file) =>
              `  ${file.path.split("/").pop() ?? file.path}${file.isOwn ? " (this device)" : ""}${file.version ? `, version ${file.version}` : ""}: ${
                file.unreadable
                  ? "UNREADABLE, skipped"
                  : `${file.entryCount} entries, changed ${new Date(file.modifiedAt).toLocaleString()}`
              }`,
          ),
        ]
      : []),
    `Entries in file: ${state.entryCount} (${state.readEntryCount} marked read)`,
    `Feeds read through by a device: ${state.readThroughFeedCount}`,
    `Entries for feeds this device doesn't have: ${state.entriesForUnknownFeeds}`,
    `Feeds: ${input.feedCount} (${input.unloadedFeedCount} with no articles loaded)`,
    `Articles on this device: ${state.loadedItemCount} (${state.unreadItemCount} unread)`,
    `Unread here but read in the file: ${state.unreadButReadOnDisk}`,
    `Unread here with no entry in the file: ${state.unreadWithNoEntryOnDisk}`,
    `  ...of which the file has under another feed ID: ${state.unreadFoundUnderOtherFeedId}`,
    ...(state.unreadNoEntryNoMark === undefined
      ? []
      : [
          `  ...in a feed no device marked read through: ${state.unreadNoEntryNoMark}`,
          `  ...published after the feed was marked read through: ${state.unreadNoEntryAfterMark ?? 0}`,
          `  ...with no publish date: ${state.unreadNoEntryUndated ?? 0}`,
          `  ...that the read-through point should have marked read: ${state.unreadNoEntryCovered ?? 0}`,
        ]),
    `Unread here and unread in the file: ${state.unreadAndUnreadOnDisk}`,
    ...(state.samplesWithNoEntry.length > 0
      ? [
          "Examples with no entry:",
          ...state.samplesWithNoEntry.map((sample) => `  ${sample}`),
        ]
      : []),
    ...(Object.keys(state.unreadOnDiskBySource ?? {}).length > 0
      ? [
          "Unread in the file, by the device file that recorded it:",
          ...Object.entries(state.unreadOnDiskBySource ?? {})
            .sort((a, b) => b[1] - a[1])
            .map(([source, count]) => `  ${source}: ${count}`),
        ]
      : []),
    ...((state.samplesUnreadOnDisk ?? []).length > 0
      ? [
          "Examples unread in the file:",
          ...(state.samplesUnreadOnDisk ?? []).map((sample) => `  ${sample}`),
        ]
      : []),
    "",
    "What this suggests:",
    ...suggestions(input),
  ];
  return lines.join("\n");
}

function suggestions(input: SyncCheckInput): string[] {
  const state = input.userState;
  const found: string[] = [];

  if (input.storageMode !== "vault-shards-v2") {
    found.push(
      "- This storage mode can't keep read state in sync. Switch to shard storage v2 in settings.",
    );
  }
  if (state.status === "missing") {
    found.push(
      "- There's no read state note on this device yet. It is written a few minutes after Obsidian opens, or when you mark something read.",
    );
  }
  const deviceNotes = state.sourceFiles.filter((file) =>
    /^Read state \(.+\)\.md$/.test(file.path.split("/").pop() ?? ""),
  );
  if (
    state.status === "ok" &&
    state.sourceFiles.length > 0 &&
    !deviceNotes.some((file) => !file.isOwn)
  ) {
    found.push(
      "- No other device's \"Read state (...).md\" note has arrived here. Update RSS Reader on every device, leave each open a few minutes, then check that the RSS Reader data folder is not excluded in Obsidian's Sync settings.",
    );
  }
  if (state.status === "unreadable") {
    found.push(
      "- The article state file can't be read. It may be half-synced; wait for \"Fully synced\" and check again.",
    );
  }
  if (state.unreadButReadOnDisk > 0) {
    found.push(
      `- ${state.unreadButReadOnDisk} articles are read in the file but not on screen. Tap "Reload from disk".`,
    );
  }
  if (state.unreadFoundUnderOtherFeedId > 0) {
    found.push(
      `- ${state.unreadFoundUnderOtherFeedId} unread articles are in the file under a different feed ID, so the devices give the same feeds different IDs.`,
    );
  } else if (
    state.entriesForUnknownFeeds > 0 &&
    state.unreadWithNoEntryOnDisk > 0
  ) {
    found.push(
      "- The file has entries for feeds this device doesn't know, so the devices may give the same feeds different IDs. Compare this report from both devices.",
    );
  }
  if (
    state.status === "ok" &&
    state.unreadWithNoEntryOnDisk > 0 &&
    state.entriesForUnknownFeeds === 0
  ) {
    found.push(
      `- ${state.unreadWithNoEntryOnDisk} unread articles aren't in the file at all: the other device either never had them or its changes haven't arrived. Compare "Files read" on both devices: each should list every device's "Read state (...).md" note.`,
    );
  }
  if (state.unreadAndUnreadOnDisk > 0) {
    found.push(
      `- ${state.unreadAndUnreadOnDisk} unread articles are also unread in the file. If you marked them read, a save from a device that still had them unread replaced that.`,
    );
  }
  if (
    input.backgroundTasks === true &&
    input.lastRefreshAt !== undefined &&
    (!input.lastRefreshAt ||
      input.checkedAt.getTime() - input.lastRefreshAt > 6 * 60 * 60 * 1000)
  ) {
    found.push(
      "- This device runs background tasks but hasn't refreshed in over 6 hours, so other devices may have articles it doesn't. Refresh it by hand and check that Obsidian Sync isn't busy all the time.",
    );
  }
  if (found.length === 0) {
    found.push("- Read state on this device matches the file.");
  }
  return found;
}
