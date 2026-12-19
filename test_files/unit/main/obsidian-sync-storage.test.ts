/**
 * Obsidian Sync support: settings that another device changes are picked up
 * without a restart, and storage Sync cannot carry can be moved to a vault
 * folder it does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeDeviceNote } from "../../../src/utils/device-note";
import { App, type PluginManifest } from "obsidian";

import RssDashboardPlugin from "../../../main";
import { DEFAULT_SETTINGS, type Feed } from "../../../src/types/types";

const PLUGIN_DIR = "config/plugins/rss-dashboard-mod";

function manifest(): PluginManifest {
  return {
    id: "rss-dashboard-mod",
    name: "RSS Reader",
    version: "2.7.4",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: PLUGIN_DIR,
  };
}

function sampleFeed(): Feed {
  return {
    title: "Test Feed",
    url: "https://example.com/feed.xml",
    folder: "Uncategorized",
    feedId: "feed-1",
    items: [
      {
        title: "Test Article",
        link: "https://example.com/1",
        description: "Test description",
        pubDate: "2024-01-01T00:00:00Z",
        guid: "https://example.com/1",
        read: true,
        starred: true,
        tags: [],
        feedTitle: "Test Feed",
        feedUrl: "https://example.com/feed.xml",
        coverImage: "",
      },
    ],
    lastUpdated: Date.now(),
    mediaType: "article",
  };
}

async function launch(app: App, data: unknown): Promise<RssDashboardPlugin> {
  app.saveLocalStorage("rss-reader-device-id", "desktop-test");
  const plugin = new RssDashboardPlugin(app, manifest());
  plugin.loadData = vi.fn().mockResolvedValue(data);
  plugin.saveData = vi.fn().mockResolvedValue(undefined);
  await plugin.loadSettings();
  return plugin;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("settings changed by another device", () => {
  function settingsWith(overrides: Record<string, unknown>) {
    return { ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), ...overrides };
  }

  it("reloads settings when another device changed data.json", async () => {
    vi.useFakeTimers();
    const plugin = await launch(App.createMock(), settingsWith({}));
    const reload = vi.spyOn(plugin, "loadSettings").mockResolvedValue();
    plugin.loadData = vi
      .fn()
      .mockResolvedValue(settingsWith({ refreshInterval: 240 }));

    await plugin.onExternalSettingsChange();
    await vi.advanceTimersByTimeAsync(2000);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("ignores a copy that differs only by its sync stamp, so the dashboard is not redrawn", async () => {
    vi.useFakeTimers();
    const plugin = await launch(
      App.createMock(),
      settingsWith({ _syncNonce: "1-1", _syncPad: "pad" }),
    );
    const reload = vi.spyOn(plugin, "loadSettings").mockResolvedValue();
    plugin.loadData = vi
      .fn()
      .mockResolvedValue(
        settingsWith({ _syncNonce: "2-7", _syncPad: "longer pad" }),
      );

    await plugin.onExternalSettingsChange();
    await vi.advanceTimersByTimeAsync(2000);

    expect(reload).not.toHaveBeenCalled();
  });

  it("ignores the change its own save just wrote", async () => {
    vi.useFakeTimers();
    const plugin = await launch(App.createMock(), settingsWith({}));
    const reload = vi.spyOn(plugin, "loadSettings").mockResolvedValue();
    plugin.loadData = vi
      .fn()
      .mockResolvedValue(settingsWith({ refreshInterval: 240 }));

    await plugin.writeWithWatcherSuppressed(async () => {});
    await plugin.onExternalSettingsChange();
    await vi.advanceTimersByTimeAsync(2000);

    expect(reload).not.toHaveBeenCalled();
  });
});

describe("moving storage to the Utilities/RSS Reader data folder", () => {
  it("rewrites shards and article state out of the plugin folder", async () => {
    const app = App.createMock();
    const pluginDir = `${app.vault.configDir}/plugins/rss-dashboard-mod`;
    const plugin = await launch(app, {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: `${pluginDir}/data/feeds`,
      metadataStorageFolder: `${pluginDir}/data`,
    });
    plugin.settings.feeds.push(sampleFeed());
    await plugin.saveSettings();
    expect(plugin.hasUnsyncableStorage()).toBe(true);

    expect(await plugin.moveStorageToDataFolder()).toBe(true);

    const adapter = app.vault.adapter;
    expect(plugin.settings.storageFolder).toBe("Utilities/RSS Reader/feeds");
    expect(plugin.settings.metadataStorageFolder).toBe("Utilities/RSS Reader");
    expect(
      await adapter.exists("Utilities/RSS Reader/feeds/feed-1.json"),
    ).toBe(true);
    const userState = decodeDeviceNote(
      await adapter.read("Utilities/RSS Reader/Read state (desktop-test).md"),
    ) as { states: Record<string, { read?: boolean; starred?: boolean }> };
    expect(Object.values(userState.states)[0]).toMatchObject({
      read: true,
      starred: true,
    });
    expect(plugin.hasUnsyncableStorage()).toBe(false);
    expect(plugin.isInDataFolder()).toBe(true);
  });

  it("moves storage from another vault folder", async () => {
    const plugin = await launch(App.createMock(), {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "rss-dashboard-mod-data/feeds",
      metadataStorageFolder: "rss-dashboard-mod-data",
    });

    expect(await plugin.moveStorageToDataFolder()).toBe(true);
    expect(plugin.settings.storageFolder).toBe("Utilities/RSS Reader/feeds");
  });

  it("leaves storage already in the data folder where it is", async () => {
    const plugin = await launch(App.createMock(), {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
    });

    expect(await plugin.moveStorageToDataFolder()).toBe(false);
  });
});

describe("article state changed by another device", () => {
  const otherDevicePath = "Utilities/RSS Reader/user-state.mobile-other.json";

  async function startWatching(app: App) {
    app.saveLocalStorage("rss-reader-device-id", "desktop-test");
    await app.vault.adapter.mkdir("Utilities/RSS Reader/feeds");
    // The phone's file, already synced in before Obsidian starts here.
    await app.vault.adapter.write(
      otherDevicePath,
      JSON.stringify({
        version: 3,
        states: { "feed-1:https://example.com/1": { read: true, updatedAt: 1 } },
      }),
    );
    const handlers: Record<string, (...args: unknown[]) => void> = {};
    app.vault.on = vi.fn(
      (event: string, callback: (...args: unknown[]) => void) => {
        handlers[event] = callback;
        return {};
      },
    ) as never;
    const plugin = new RssDashboardPlugin(app, manifest());
    plugin.loadData = vi.fn().mockResolvedValue({
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
    });
    plugin.saveData = vi.fn().mockResolvedValue(undefined);
    await plugin.onload();
    plugin.settings.feeds.push(sampleFeed());
    await plugin.saveSettings();
    const reload = vi.spyOn(plugin, "loadSettings").mockResolvedValue();
    // Let the watcher's suppression of the plugin's own save expire.
    (plugin as unknown as { suppressWatcherUntil: number }).suppressWatcherUntil = 0;
    return {
      plugin,
      reload,
      modify: (path = otherDevicePath) => handlers.modify?.({ path }),
    };
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(2000);
  }

  it("reloads when another device's article state file brings a real change", async () => {
    vi.useFakeTimers();
    const app = App.createMock();
    const { reload, modify } = await startWatching(app);
    await app.vault.adapter.write(
      otherDevicePath,
      JSON.stringify({
        version: 3,
        states: { "feed-1:https://example.com/1": { read: false, updatedAt: 2 } },
      }),
    );

    modify();
    await settle();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload for a copy that differs only by its sync stamp", async () => {
    vi.useFakeTimers();
    const app = App.createMock();
    const { reload, modify } = await startWatching(app);
    const file = JSON.parse(await app.vault.adapter.read(otherDevicePath)) as Record<
      string,
      unknown
    >;
    file._syncNonce = "999-1";
    await app.vault.adapter.write(otherDevicePath, JSON.stringify(file));

    modify();
    await settle();

    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload for this device's own article state file", async () => {
    vi.useFakeTimers();
    const app = App.createMock();
    const { reload, modify } = await startWatching(app);

    modify("Utilities/RSS Reader/Read state (desktop-test).md");
    await settle();

    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a saved article whose note has not synced here yet", () => {
  it("stays saved and is only flagged, writing nothing", async () => {
    const plugin = await launch(App.createMock(), {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
    });
    const feed = sampleFeed();
    feed.items[0].saved = true;
    feed.items[0].savedFilePath = "RSS articles/Not synced yet.md";
    feed.items[0].tags = [{ name: "saved", color: "#fff" }];
    plugin.settings.feeds.push(feed);
    (
      plugin as unknown as { initializeSettingsBackedServices: () => void }
    ).initializeSettingsBackedServices();
    vi.mocked(plugin.saveData).mockClear();

    await (
      plugin as unknown as { validateSavedArticles: () => Promise<void> }
    ).validateSavedArticles();

    expect(feed.items[0]).toMatchObject({
      saved: true,
      savedFilePath: "RSS articles/Not synced yet.md",
      savedNoteMissing: true,
      tags: [{ name: "saved", color: "#fff" }],
    });
    expect(plugin.saveData).not.toHaveBeenCalled();
  });
});

describe("opening Obsidian writes nothing", () => {
  it("loads without writing data.json or a settings file", async () => {
    const app = App.createMock();
    const data = {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
      feeds: [{ ...sampleFeed(), items: undefined }],
    };
    await app.vault.adapter.mkdir("Utilities/RSS Reader/feeds");
    const write = vi.spyOn(app.vault.adapter, "write");

    const plugin = await launch(app, data);

    expect(plugin.saveData).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});

describe("moving to per-device notes", () => {
  function v2Data() {
    return {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
      feeds: [{ ...sampleFeed(), items: undefined }],
    };
  }
  const writeNotes = (plugin: RssDashboardPlugin) =>
    (
      plugin as unknown as { writeMissingDeviceNotesWhenSettled(): Promise<void> }
    ).writeMissingDeviceNotesWhenSettled();

  it("writes this device's notes once Sync has settled, keeping the old files", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
    const app = App.createMock();
    await app.vault.adapter.mkdir("Utilities/RSS Reader/feeds");
    const oldStatePath = "Utilities/RSS Reader/user-state.desktop-test.json";
    await app.vault.adapter.write(
      oldStatePath,
      JSON.stringify({
        version: 3,
        states: { "feed-1:https://example.com/1": { read: true, updatedAt: 1, changedAt: { read: 1 } } },
      }),
    );
    const plugin = await launch(app, v2Data());

    // Not settled yet: Obsidian opened moments ago.
    await writeNotes(plugin);
    expect(await app.vault.adapter.exists("Utilities/RSS Reader/Read state (desktop-test).md")).toBe(false);

    vi.setSystemTime(new Date("2026-12-01T09:05:00Z"));
    await writeNotes(plugin);

    const note = decodeDeviceNote(
      await app.vault.adapter.read("Utilities/RSS Reader/Read state (desktop-test).md"),
    ) as { states: Record<string, { read?: boolean }> };
    expect(note.states["feed-1:https://example.com/1"]).toMatchObject({ read: true });
    expect(await app.vault.adapter.exists("Utilities/RSS Reader/Settings (desktop-test).md")).toBe(true);
    expect(await app.vault.adapter.exists(oldStatePath)).toBe(true);
  });
});

describe("a hand refresh on the phone", () => {
  it("drops old articles read on another device once their read state applies, even with unread protected", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T08:00:00Z"));
    const app = App.createMock();
    await app.vault.adapter.mkdir("Utilities/RSS Reader/feeds");
    // The desktop read the old article.
    await app.vault.adapter.write(
      "Utilities/RSS Reader/Read state (desktop-other).md",
      JSON.stringify({
        version: 3,
        states: {
          "feed-1:https://example.com/old": {
            read: true,
            updatedAt: Date.parse("2026-12-16T21:00:00Z"),
            changedAt: { read: Date.parse("2026-12-16T21:00:00Z") },
          },
        },
      }),
    );
    const plugin = await launch(app, {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
      protectUnread: true,
      feeds: [{ ...sampleFeed(), items: undefined, autoDeleteDuration: 7 }],
    });
    // The refresh brought both back as new: the old one looked unread, so
    // "protect unread" kept it past auto-delete.
    const article = (guid: string, pubDate: string) => ({
      ...sampleFeed().items[0],
      guid: `https://example.com/${guid}`,
      link: `https://example.com/${guid}`,
      title: guid,
      pubDate,
      read: false,
      starred: false,
    });
    plugin.settings.feeds[0].items = [
      article("new", "2026-12-16T12:00:00Z"),
      article("old", "2026-11-01T12:00:00Z"),
    ];

    await plugin.saveSettings();
    await (
      plugin as unknown as {
        applyRetentionAfterReadState(urls: string[]): Promise<void>;
      }
    ).applyRetentionAfterReadState([plugin.settings.feeds[0].url]);

    expect(plugin.settings.feeds[0].items.map((item) => item.title)).toEqual(["new"]);
  });
});

describe("read marks that arrive while a refresh is running", () => {
  it("are kept when the refresh finishes with its older copy of the feed", async () => {
    const app = App.createMock();
    await app.vault.adapter.mkdir("Utilities/RSS Reader/feeds");
    const plugin = await launch(app, {
      ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      storageMode: "vault-shards-v2",
      storageFolder: "Utilities/RSS Reader/feeds",
      metadataStorageFolder: "Utilities/RSS Reader",
      feeds: [{ ...sampleFeed(), items: undefined }],
    });
    const article = (guid: string, read: boolean) => ({
      ...sampleFeed().items[0],
      guid: `https://example.com/${guid}`,
      link: `https://example.com/${guid}`,
      title: guid,
      read,
      starred: false,
    });
    // The refresh starts from the feed as it was: "old" unread.
    plugin.settings.feeds[0].items = [article("old", false)];
    const feedAtStart = plugin.settings.feeds[0];
    const refreshed = {
      ...feedAtStart,
      items: [article("new", false), { ...feedAtStart.items[0] }],
    };

    // Meanwhile the phone's read mark arrives and a reload shows "old" read.
    plugin.settings.feeds[0] = { ...feedAtStart, items: [article("old", true)] };

    (
      plugin as unknown as {
        finalizeRefreshAttempt(feed: unknown, updated: unknown): void;
      }
    ).finalizeRefreshAttempt(feedAtStart, refreshed);

    const items = plugin.settings.feeds[0].items;
    expect(items.find((entry) => entry.title === "old")?.read).toBe(true);
    expect(items.find((entry) => entry.title === "new")?.read).toBe(false);
  });
});
