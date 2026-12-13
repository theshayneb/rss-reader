/**
 * Per-device sync notes. Each device writes its own read state and shared
 * settings into a Markdown note in the data folder. Obsidian Sync always
 * carries Markdown notes, so no "Sync all other types" setting is needed,
 * and since only one device ever writes each note, Sync never has two
 * versions of it to choose between.
 *
 * The note holds one fenced JSON block after a short line telling people not
 * to edit it.
 */

/** `Read state (<deviceId>).md` or `Settings (<deviceId>).md`. */
const DEVICE_NOTE_NAME = /^(Read state|Settings) \(([A-Za-z0-9_-]+)\)\.md$/;

export type DeviceNoteKind = "Read state" | "Settings";

const FENCE_OPEN = "```json\n";
const FENCE_CLOSE = "\n```";

export function deviceNoteName(kind: DeviceNoteKind, deviceId: string): string {
  return `${kind} (${deviceId}).md`;
}

/** The note kind a file name belongs to, or null when it is not a device note. */
export function deviceNoteKind(fileName: string): DeviceNoteKind | null {
  const match = DEVICE_NOTE_NAME.exec(fileName);
  return match ? (match[1] as DeviceNoteKind) : null;
}

export function encodeDeviceNote(
  kind: DeviceNoteKind,
  deviceId: string,
  data: unknown,
): string {
  const what = kind === "Read state" ? "read, starred and tag state" : "shared settings";
  return (
    `RSS Reader keeps this device's ${what} here so Obsidian Sync can carry it to your other devices. ` +
    `Written only by ${deviceId}. Do not edit: it is replaced on every change.\n\n` +
    `${FENCE_OPEN}${JSON.stringify(data)}${FENCE_CLOSE}\n`
  );
}

/** Parses a device note, or a plain JSON file from older versions. Throws when unreadable. */
export function decodeDeviceNote(text: string): unknown {
  const start = text.indexOf(FENCE_OPEN);
  if (start === -1) {
    return JSON.parse(text);
  }
  const end = text.lastIndexOf(FENCE_CLOSE);
  if (end <= start) {
    throw new Error("Device note has no closing fence");
  }
  return JSON.parse(text.slice(start + FENCE_OPEN.length, end));
}
