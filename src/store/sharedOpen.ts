import { z } from "zod";
import { loadDiagram } from "@/analysis/load";
import { CAPS } from "@/model/caps";
import type { Diagram } from "@/model/schema";
import {
  deleteLink,
  findLocalFor,
  writeLink,
  type LinkRecord,
  type ShareStatus,
} from "./sharedLink";
import { openSaved, saveDiagram, suffixTitle, type KeyValueStore } from "./storage";

/** Spec §6.1: shown for an unknown or expired id. */
export const SHARED_GONE =
  "This diagram is no longer on the server. Diagrams are removed 90 days after they were last used.";

/** The header text next to "Saved in this browser" (spec §6.2). */
export const SHARE_STATUS_TEXT: Record<ShareStatus, string> = {
  shared: "Saved · shared",
  pushing: "Saving…",
  retrying: "Not shared yet · retrying",
  removed: "No longer on the server",
};

/** Spec §6.5, with the host this server is reached at. */
export const sharePopoverText = (host: string): string =>
  `Stored on ${host} so your chat can see your edits. Anyone with the link can view and edit it. Removed 90 days after last use.`;

export const shareLink = (origin: string, sharedId: string): string => `${origin}/d/${sharedId}`;

export const shareHost = (origin: string): string => new URL(origin).host;

/** The person's version after a conflict, saved apart so nothing is lost (spec §6.4). */
export function conflictCopy(mine: Diagram, now: string, id: string): Diagram {
  return {
    ...mine,
    id,
    title: suffixTitle(mine.title, " (your version)", CAPS.titleLength),
    createdAt: now,
    updatedAt: now,
  };
}

export type ImportResult =
  /** Already linked in this browser: open that local diagram. */
  | { kind: "local"; localId: string }
  /** Fetched and saved as a new local diagram. */
  | { kind: "opened"; diagram: Diagram; link: LinkRecord }
  | { kind: "gone" }
  | { kind: "failed" };

const bodySchema = z.object({ rev: z.number().int().min(1), diagram: z.unknown() });

const inFlight = new Map<string, Promise<ImportResult>>();

/**
 * Opening /d/{id} (spec §6.1): reuses the local diagram linked to this shared id, else
 * reads the server copy and keeps it as a new local diagram with a link record.
 */
export function importShared(
  kv: KeyValueStore,
  fetchFn: typeof fetch,
  sharedId: string,
  opts: { now: string; newId: () => string },
): Promise<ImportResult> {
  // React runs effects twice in development: one import, so one local diagram, per link.
  let running = inFlight.get(sharedId);
  if (!running) {
    running = runImport(kv, fetchFn, sharedId, opts).finally(() => inFlight.delete(sharedId));
    inFlight.set(sharedId, running);
  }
  return running;
}

async function runImport(
  kv: KeyValueStore,
  fetchFn: typeof fetch,
  sharedId: string,
  opts: { now: string; newId: () => string },
): Promise<ImportResult> {
  const known = await findLocalFor(kv, sharedId);
  if (known) {
    if (await openSaved(kv, known)) return { kind: "local", localId: known };
    // Its diagram is gone or damaged: the stale link must not shadow the new one.
    await deleteLink(kv, known);
  }
  let res: Response;
  try {
    res = await fetchFn(`/api/shared/${encodeURIComponent(sharedId)}`);
  } catch {
    return { kind: "failed" };
  }
  if (res.status === 404) return { kind: "gone" };
  if (res.status !== 200) return { kind: "failed" };
  const body = bodySchema.safeParse(await res.json().catch(() => null));
  const loaded = body.success ? loadDiagram(body.data.diagram) : null;
  if (!body.success || !loaded?.ok) return { kind: "failed" };
  const diagram: Diagram = { ...loaded.value, id: opts.newId() };
  const link: LinkRecord = { sharedId, rev: body.data.rev, diagramId: loaded.value.id };
  try {
    await saveDiagram(kv, diagram, opts.now);
    await writeLink(kv, diagram.id, link);
  } catch {
    return { kind: "failed" };
  }
  return { kind: "opened", diagram, link };
}
