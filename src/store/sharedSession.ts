import { createFollower, type Follower, type FollowerDeps } from "./sharedFollow";
import { createSharedSync, type LinkRecord, type SharedSync } from "./sharedLink";
import type { KeyValueStore } from "./storage";

/**
 * The sync and its follower, wired to each other. A conflict is routed to this follower
 * itself, which outlives the editor's use of it: one arriving after the editor switched
 * to another diagram is still stored (server version and the person's copy).
 */
export function openSharedSession(
  opts: Omit<FollowerDeps, "sync" | "unpushed"> & {
    kv: KeyValueStore;
    link: LinkRecord;
    fetch: typeof fetch;
  },
): { sync: SharedSync; follower: Follower } {
  const { kv, link, fetch: fetchFn, ...deps } = opts;
  const sync = createSharedSync({
    kv,
    localId: deps.localId,
    link,
    fetch: fetchFn,
    onConflict: (latest, mine, label) => follower.conflict(latest, mine, label),
  });
  const follower = createFollower({ ...deps, sync, unpushed: link.unpushed === true });
  return { sync, follower };
}
