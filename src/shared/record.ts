import { z } from "zod";
import { loadDiagram } from "@/analysis/load";
import { err, formatIssues, ok, type Result } from "@/model/result";
import type { Diagram } from "@/model/schema";

export type Writer = "agent" | "site";

/** What the server keeps per shared diagram (spec §5). */
export interface SharedRecord {
  id: string;
  /** +1 on every write. */
  rev: number;
  diagram: Diagram;
  /** What an LLM last saw, for the "changed outside this chat" note. */
  agentBase?: { rev: number; diagram: Diagram };
  /** The last 20 revisions and who wrote them. */
  writers: { rev: number; by: Writer }[];
  /** ISO 8601. */
  createdAt: string;
  updatedAt: string;
  lastAccessAt: string;
}

/** 22 chars of base64url: 128 random bits, no padding. */
export const SHARED_ID = /^[A-Za-z0-9_-]{22}$/;

export const MAX_RECORD_BYTES = 131_072;
const MAX_WRITERS = 20;

export function newSharedId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const NOT_A_REF = "That is not a diagram link or id.";

/** A bare id, or a link ending in /d/{id} (optional trailing slash, query or fragment). */
export function parseSharedRef(input: string): Result<string> {
  const text = input.trim();
  if (SHARED_ID.test(text)) return ok(text);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return err(NOT_A_REF);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return err(NOT_A_REF);
  const match = /^\/d\/([^/]+)\/?$/.exec(url.pathname);
  const id = match?.[1];
  if (id === undefined || !SHARED_ID.test(id)) return err(NOT_A_REF);
  return ok(id);
}

const recordShape = z.object({
  id: z.string().regex(SHARED_ID),
  rev: z.number().int().min(1),
  diagram: z.unknown(),
  agentBase: z.object({ rev: z.number().int().min(1), diagram: z.unknown() }).optional(),
  writers: z.array(z.object({ rev: z.number().int().min(1), by: z.enum(["agent", "site"]) })),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastAccessAt: z.string(),
});

/**
 * Untrusted stored data → a record. Both diagrams go through loadDiagram (parse, migrate,
 * validate, number loops), so anything returned holds valid diagrams.
 */
export function parseRecord(raw: unknown): Result<SharedRecord> {
  const shape = recordShape.safeParse(raw);
  if (!shape.success) return err(formatIssues(shape.error));
  const { diagram, agentBase, ...rest } = shape.data;
  const loaded = loadDiagram(diagram);
  if (!loaded.ok) return err(`diagram: ${loaded.error}`);
  if (!agentBase) return ok({ ...rest, diagram: loaded.value });
  const base = loadDiagram(agentBase.diagram);
  if (!base.ok) return err(`agentBase.diagram: ${base.error}`);
  return ok({
    ...rest,
    diagram: loaded.value,
    agentBase: { rev: agentBase.rev, diagram: base.value },
  });
}

export function recordTooLarge(r: SharedRecord): boolean {
  return new TextEncoder().encode(JSON.stringify(r)).length > MAX_RECORD_BYTES;
}

/** The writers list with this record's revision added, keeping the last 20. */
export function pushWriter(r: SharedRecord, by: Writer): SharedRecord["writers"] {
  return [...r.writers, { rev: r.rev, by }].slice(-MAX_WRITERS);
}
