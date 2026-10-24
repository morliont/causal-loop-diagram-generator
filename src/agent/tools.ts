import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { applyBatch } from "@/commands/apply";
import { summarize } from "@/commands/summary";
import { placeBatch } from "@/layout/placeBatch";
import { createEmptyDiagram } from "@/model/diagram";
import { newUuid } from "@/model/uuid";
import type { Limits } from "@/limits/limits";
import { newSharedId, parseSharedRef, type SharedRecord } from "@/shared/record";
import type { SharedRepo } from "@/shared/repo";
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

const GONE =
  "That diagram is no longer on the server. Diagrams are removed 90 days after they were last used.";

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
  if (!(await deps.limits.allow("dailyCreate", "global"))) {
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
          : "The diagram could not be stored. Please try again.",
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
  if (!record) return errorResponse(GONE);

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
