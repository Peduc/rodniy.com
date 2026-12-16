import { enqueue, one, setting, setSetting, transaction } from "./db.ts";
import { username } from "./providers.ts";

export const syncInterval = 6 * 60 * 60 * 1000;
export function syncPlan() {
  const owner = setting("owner", "");
  const latest = one(
    "SELECT created FROM jobs WHERE kind='import' AND status='complete' AND json_extract(payload,'$.owner')=? ORDER BY created DESC LIMIT 1",
    owner,
  );
  const enabled = setting("autoSync", true);
  const next = enabled && latest ? Math.max(
    setting("lastSync", 0) + syncInterval,
    setting("nextSyncAttempt", 0),
  ) : null;
  return { enabled, next, since: latest?.created };
}

export function queueImport(manualOwner?: string, now = Date.now()) {
  return transaction(() => {
    const active = one("SELECT id FROM jobs WHERE kind='import' AND status IN ('queued','running')");
    if (active) return active.id;
    if (manualOwner) {
      setSetting("owner", manualOwner);
      return enqueue("import", { owner: manualOwner });
    }
    const { next, since } = syncPlan();
    if (!next || now < next) return;
    const owner = username(setting("owner", ""));
    setSetting("nextSyncAttempt", now + syncInterval);
    return enqueue("import", { owner, since });
  });
}

export function recentArchives(urls: string[], since?: number) {
  if (!since) return urls;
  // Overlap the previous day for late games and the UTC month boundary.
  const month = new Date(since - 86400000).toISOString().slice(0, 7).replace("-", "/");
  return urls.filter(url => url.slice(-7) >= month);
}
