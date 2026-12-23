import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { applyBatch, type Rejection } from "@/commands/apply";
import { summarize } from "@/commands/summary";
import { placeBatch } from "@/layout/placeBatch";
import { createEmptyDiagram } from "@/model/diagram";
import { LINK_ID, VAR_ID, idNumber } from "@/model/ids";
import { newUuid } from "@/model/uuid";
import type { Limits } from "@/limits/limits";
import type { Diagram } from "@/model/schema";
import { newSharedId, parseSharedRef, pushWriter, type SharedRecord } from "@/shared/record";
import type { SharedRepo } from "@/shared/repo";
import { alertOncePerDay } from "@/shared/alert";
import { changeLine } from "./encode";
import { buildResponse, errorResponse, type ToolResponse } from "./response";

export interface AgentDeps {
  repo: SharedRepo;
  limits: Limits;
  now: () => string;
  /** Origin of the site, without a trailing slash. */
  baseUrl: string;
}

const linkFor = (deps: AgentDeps, id: string) => `${deps.baseUrl}/d/${id}`;

export const STORE_FAILED = "The diagram could not be stored. Please try again.";

/** `allow` can throw when Redis is down; that counts as a storage failure, never a 500. */
async function checkLimit(
  deps: AgentDeps,
  kind: "dailyCreate" | "diagramWrite",
  key: string,
): Promise<"allowed" | "denied" | "failed"> {
  try {
    return (await deps.limits.allow(kind, key)) ? "allowed" : "denied";
  } catch {
    return "failed";
  }
}

const GONE =
  "That diagram is no longer on the server. Diagrams are removed 90 days after they were last used.";

/** Fix #57: a missing get_diagram target is a dead end, so echo the id and point at the way out. */
function notFound(id: string): string {
  return (
    `Diagram \`${id}\` not found. It may have been deleted, or the share link is wrong. ` +
    "Create a new diagram with `create_causal_loop_diagram`, then share " +
    "`loops.thijsmorlion.com/d/<new-id>`."
  );
}

/** Spec §7.3: what changed on the site since the agent last looked, as a change line. */
export function siteEditsLine(record: SharedRecord): string | undefined {
  const base = record.agentBase;
  if (!base || base.rev >= record.rev) return undefined;
  const before = labelLoops(base.diagram, findLoops(base.diagram));
  const after = labelLoops(record.diagram, findLoops(record.diagram));
  return changeLine(summarize(base.diagram, record.diagram, before, after), [], []);
}

export async function createDiagram(
  deps: AgentDeps,
  input: { title: string; context?: string; commands: unknown[] },
): Promise<ToolResponse> {
  // The fuse counts attempts, not successes, on purpose.
  const fuse = await checkLimit(deps, "dailyCreate", "global");
  if (fuse === "failed") return errorResponse(STORE_FAILED);
  if (fuse === "denied") {
    // A fixed line a log alert can match (README, env section). No content.
    console.warn("daily-create-fuse-tripped");
    await alertOncePerDay(
      "daily-create-fuse",
      "Loops: the daily cap on new diagrams was reached. New diagrams are refused until tomorrow.",
    );
    return errorResponse("The diagram tool is busy today. Please try again tomorrow.");
  }
  const now = deps.now();
  const prefix: unknown[] = [{ op: "setTitle", title: input.title }];
  if (input.context !== undefined) prefix.push({ op: "setContext", text: input.context });

  // Title and context go in their own batch so they do not count toward the caller's cap.
  const head = applyBatch(createEmptyDiagram({ id: newUuid(), now }), prefix, {
    source: "ai",
    now,
  });
  const failedPrefix = head.rejected[0];
  if (failedPrefix) {
    return errorResponse(
      `The diagram was not created: ${failedPrefix.index === 0 ? "title" : "context"} ${failedPrefix.reason}.`,
    );
  }
  const result = applyBatch(head.diagram, input.commands, { source: "ai", now });
  const rejected = result.rejected;
  const diagram = placeBatch(result);

  const id = newSharedId();
  const record: SharedRecord = {
    id,
    rev: 1,
    diagram,
    agentBase: { rev: 1, diagram },
    writers: [{ rev: 1, by: "agent" }],
    createdAt: now,
    updatedAt: now,
    lastAccessAt: now,
  };
  const stored = await deps.repo.create(record);
  if (!stored.ok) {
    return errorResponse(
      stored.reason === "full"
        ? "The diagram tool is full right now. Please try again later."
        : stored.reason === "tooLarge"
          ? "That diagram is too large to store."
          : STORE_FAILED,
    );
  }
  return buildResponse({
    id,
    rev: 1,
    link: linkFor(deps, id),
    diagram,
    changeLine: changeLine(result.summary, rejected, input.commands),
    rejected,
  });
}

export async function getDiagram(
  deps: AgentDeps,
  input: { diagram: string },
): Promise<ToolResponse> {
  const ref = parseSharedRef(input.diagram);
  if (!ref.ok) return errorResponse(ref.error);
  const record = await deps.repo.get(ref.value);
  if (!record) return errorResponse(notFound(ref.value));

  const siteEdits = siteEditsLine(record);
  await deps.repo.setAgentBase(record.id, record.rev, record.diagram);
  return buildResponse({
    id: record.id,
    rev: record.rev,
    link: linkFor(deps, record.id),
    diagram: record.diagram,
    changeLine: "Current diagram.",
    rejected: [],
    ...(siteEdits !== undefined ? { siteEdits } : {}),
  });
}

const MAX_EDIT_ATTEMPTS = 3;

const REF_FIELDS = ["from", "to", "variable", "link", "loop"] as const;

/** True when the id was handed out once (below the counter) but is no longer in the diagram. */
function wasDeleted(ref: string, d: Diagram): boolean {
  if (VAR_ID.test(ref)) {
    return idNumber(ref) < d.counters.nextVariable && !Object.hasOwn(d.variables, ref);
  }
  if (LINK_ID.test(ref)) {
    return idNumber(ref) < d.counters.nextLink && !Object.hasOwn(d.links, ref);
  }
  return false;
}

/** The first stored id (v1, l2) a command names that the site has since removed. */
function missingId(command: unknown, diagram: Diagram): string | undefined {
  if (typeof command !== "object" || command === null) return undefined;
  for (const field of REF_FIELDS) {
    const value = (command as Record<string, unknown>)[field];
    const refs = Array.isArray(value) ? value : [value];
    for (const ref of refs) {
      if (typeof ref === "string" && wasDeleted(ref, diagram)) return ref;
    }
  }
  return undefined;
}

/** Spec §7.3: a rejection that names something the site removed says so. Locked stays locked. */
function explainStale(rejected: Rejection[], commands: unknown[], latest: Diagram): Rejection[] {
  return rejected.map((r) => {
    const id = missingId(commands[r.index], latest);
    return id === undefined
      ? r
      : { ...r, reason: `${id} no longer exists; see current diagram below` };
  });
}

export async function editDiagram(
  deps: AgentDeps,
  input: { diagram: string; commands: unknown[] },
): Promise<ToolResponse> {
  const ref = parseSharedRef(input.diagram);
  if (!ref.ok) return errorResponse(ref.error);
  const id = ref.value;
  // Unknown ids must not create limiter keys (random-id probes), so existence comes first.
  let known: number | null;
  try {
    known = await deps.repo.getRev(id);
  } catch {
    return errorResponse(STORE_FAILED);
  }
  if (known === null) return errorResponse(GONE);
  const writes = await checkLimit(deps, "diagramWrite", id);
  if (writes === "failed") return errorResponse(STORE_FAILED);
  if (writes === "denied") {
    return errorResponse("This diagram is changing too fast. Wait a minute and try again.");
  }

  for (let attempt = 0; attempt < MAX_EDIT_ATTEMPTS; attempt++) {
    const latest = await deps.repo.get(id);
    if (!latest) return errorResponse(GONE);

    // The note compares what the LLM last saw with the revision we are about to edit.
    const siteEdits = siteEditsLine(latest);
    const now = deps.now();
    const result = applyBatch(latest.diagram, input.commands, { source: "ai", now });
    const rejected = explainStale(result.rejected, input.commands, latest.diagram);
    if (!result.changed) {
      // Nothing to write: no revision bump, but the LLM has now seen this revision.
      await deps.repo.setAgentBase(id, latest.rev, latest.diagram);
      return buildResponse({
        id,
        rev: latest.rev,
        link: linkFor(deps, id),
        diagram: latest.diagram,
        changeLine: changeLine(result.summary, rejected, input.commands),
        rejected,
        ...(siteEdits !== undefined ? { siteEdits } : {}),
      });
    }
    const diagram = placeBatch(result);
    const rev = latest.rev + 1;
    const next: SharedRecord = {
      ...latest,
      rev,
      diagram,
      agentBase: { rev, diagram },
      writers: pushWriter({ ...latest, rev }, "agent"),
      updatedAt: now,
      lastAccessAt: now,
    };
    const written = await deps.repo.replace(id, latest.rev, next);
    if (!written.ok) {
      if (written.reason === "conflict") continue;
      return errorResponse(
        written.reason === "tooLarge"
          ? "This change would make the diagram too large."
          : written.reason === "missing"
            ? GONE
            : STORE_FAILED,
      );
    }
    return buildResponse({
      id,
      rev,
      link: linkFor(deps, id),
      diagram,
      changeLine: changeLine(result.summary, rejected, input.commands),
      rejected,
      ...(siteEdits !== undefined ? { siteEdits } : {}),
    });
  }
  return errorResponse("The diagram changed while saving. Please try again.");
}
