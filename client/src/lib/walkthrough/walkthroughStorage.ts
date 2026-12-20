/**
 * Account-scoped, browser-local presentation preferences.
 * Never grants feature access or changes nutrition data.
 */
export const WALKTHROUGH_SCHEMA_VERSION = 1;

export type WalkthroughPageStatus = "completed" | "skipped";

export interface WalkthroughPageRecord {
  status: WalkthroughPageStatus;
  version: number;
}

export interface WalkthroughPreferences {
  enabled: boolean;
  pages: Record<string, WalkthroughPageRecord>;
}

type StorageAdapter = Pick<Storage, "getItem" | "setItem">;

function defaults(): WalkthroughPreferences {
  return { enabled: true, pages: {} };
}

function browserStorage(): StorageAdapter | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function validPageId(pageId: string): boolean {
  return /^[a-z][a-z0-9-]{0,79}$/.test(pageId);
}

export function walkthroughStorageKey(accountId: string): string {
  if (!accountId || accountId !== accountId.trim()
    || accountId.length > 200
    || accountId.startsWith("guest-")
    || ["guest", "anon", "anonymous"].includes(accountId)) {
    throw new Error("Walkthrough preferences require a signed-in account.");
  }

  return `mpm.walkthrough.v1:${encodeURIComponent(accountId)}`;
}

function decode(raw: string): WalkthroughPreferences | null {
  try {
    const value = JSON.parse(raw);
    if (!value || value.schemaVersion !== WALKTHROUGH_SCHEMA_VERSION
      || typeof value.enabled !== "boolean"
      || !value.pages || typeof value.pages !== "object"
      || Array.isArray(value.pages)) return null;

    const pages: Record<string, WalkthroughPageRecord> = {};

    for (const [id, entry] of Object.entries(value.pages)) {
      const record = entry as WalkthroughPageRecord | null;
      if (!validPageId(id) || !record
        || !["completed", "skipped"].includes(record.status)
        || !Number.isSafeInteger(record.version)
        || record.version < 1) continue;

      pages[id] = {
        status: record.status,
        version: record.version,
      };
    }

    return { enabled: value.enabled, pages };
  } catch {
    return null;
  }
}

export function shouldOfferWalkthrough(
  preferences: WalkthroughPreferences,
  pageId: string,
  version = 1,
): boolean {
  if (!preferences.enabled || !validPageId(pageId)) return false;
  const record = Object.hasOwn(preferences.pages, pageId)
    ? preferences.pages[pageId]
    : undefined;

  return !record || record.version < version;
}

export function createWalkthroughStore(
  accountId: string,
  storage: StorageAdapter | null = browserStorage(),
) {
  const key = walkthroughStorageKey(accountId);
  let current = defaults();
  let memoryOnly = false;
  let disposed = false;

  const snapshot = (): WalkthroughPreferences => ({
    enabled: current.enabled,
    pages: Object.fromEntries(
      Object.entries(current.pages).map(([id, entry]) => [id, { ...entry }])
    ),
  });

  function read(): WalkthroughPreferences {
    if (disposed) return defaults();
    if (storage && !memoryOnly) {
      try {
        const raw = storage.getItem(key);
        current = raw === null ? defaults() : decode(raw) ?? current;
      } catch {
        memoryOnly = true;
      }
    }
    return snapshot();
  }

  function update(
    change: (previous: WalkthroughPreferences) => WalkthroughPreferences,
  ): WalkthroughPreferences {
    if (disposed) return defaults();

    current = change(read());

    if (storage && !memoryOnly) {
      try {
        const raw = storage.getItem(key);

        // Do not overwrite unsupported or unrecognized storage records.
        if (raw !== null && !decode(raw)) {
          memoryOnly = true;
        } else {
          storage.setItem(key, JSON.stringify({
            schemaVersion: WALKTHROUGH_SCHEMA_VERSION,
            ...current,
          }));
        }
      } catch {
        memoryOnly = true;
      }
    }

    return snapshot();
  }

  return {
    read,

    setEnabled(enabled: boolean) {
      return update(previous => ({ ...previous, enabled }));
    },

    markPage(
      pageId: string,
      status: WalkthroughPageStatus,
      version = 1,
    ) {
      if (!validPageId(pageId)
        || !["completed", "skipped"].includes(status)
        || !Number.isSafeInteger(version) || version < 1) {
        throw new Error("Invalid walkthrough page record.");
      }

      return update(previous => ({
        ...previous,
        pages: {
          ...previous.pages,
          [pageId]: { status, version },
        },
      }));
    },

    resetPage(pageId: string) {
      return update(previous => {
        const pages = { ...previous.pages };
        delete pages[pageId];
        return { ...previous, pages };
      });
    },

    resetAll() {
      return update(previous => ({ ...previous, pages: {} }));
    },

    dispose() {
      disposed = true;
      current = defaults();
    },
  };
}
