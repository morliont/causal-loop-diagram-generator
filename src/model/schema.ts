import { z } from "zod";
import { CAPS } from "./caps";
import { LINK_ID, VAR_ID } from "./ids";
import { checkInvariants } from "./invariants";

export const varIdSchema = z.string().regex(VAR_ID);
export const linkIdSchema = z.string().regex(LINK_ID);
export const polaritySchema = z.enum(["+", "-"]);
export const positionSchema = z.object({ col: z.number().int(), row: z.number().int() });

export const variableSchema = z.object({
  id: varIdSchema,
  name: z.string().min(1).max(CAPS.nameLength),
  description: z.string().max(CAPS.descriptionLength).optional(),
  position: positionSchema,
  /**
   * The person pinned this variable (#72): assistant batches that would change or remove
   * it are refused, so later rebuilds work *from* it. Absent means unlocked; human edits
   * and undo are never blocked. Optional, so existing stored diagrams stay valid.
   */
  locked: z.boolean().optional(),
});

export const linkSchema = z.object({
  id: linkIdSchema,
  from: varIdSchema,
  to: varIdSchema,
  polarity: polaritySchema,
  delay: z.boolean(),
  explanation: z.string().max(CAPS.explanationLength).optional(),
  bend: z.number().min(-1).max(1).optional(),
});

export const loopEntrySchema = z.object({
  numbers: z.object({
    R: z.number().int().positive().optional(),
    B: z.number().int().positive().optional(),
  }),
  name: z.string().min(1).max(CAPS.loopNameLength).optional(),
  /** The loop's story per type; only the story for the loop's current type is shown. */
  description: z
    .object({
      R: z.string().min(1).max(CAPS.descriptionLength).optional(),
      B: z.string().min(1).max(CAPS.descriptionLength).optional(),
    })
    .optional(),
});

const counter = z.number().int().positive().max(CAPS.maxCounter);

export const countersSchema = z.object({
  nextVariable: counter,
  nextLink: counter,
  nextR: counter,
  nextB: counter,
});

const diagramShape = z.object({
  schemaVersion: z.literal(1),
  id: z.uuid(),
  title: z.string().min(1).max(CAPS.titleLength),
  titleSetByUser: z.boolean(),
  context: z.string().max(CAPS.contextLength),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  counters: countersSchema,
  variables: z.record(z.string(), variableSchema),
  links: z.record(z.string(), linkSchema),
  loops: z.record(z.string(), loopEntrySchema),
});

/**
 * Full diagram validation: shape plus cross-field invariants. Record keys are checked
 * by checkInvariants (which reports e.g. `invalid variable id "vx"`). Note that zod
 * silently drops own "__proto__" keys from records; parseDiagram rejects those first.
 */
export const diagramSchema = diagramShape.superRefine((diagram, ctx) => {
  for (const message of checkInvariants(diagram)) ctx.addIssue({ code: "custom", message });
});

export const chatEntrySchema = z.object({
  id: z.uuid(),
  ts: z.iso.datetime(),
  role: z.enum(["user", "assistant", "app"]),
  text: z.string(),
  changeSetId: z.string().optional(),
  undone: z.boolean().optional(),
});

export type Polarity = z.infer<typeof polaritySchema>;
export type Position = z.infer<typeof positionSchema>;
export type Variable = z.infer<typeof variableSchema>;
export type Link = z.infer<typeof linkSchema>;
export type LoopEntry = z.infer<typeof loopEntrySchema>;
export type Counters = z.infer<typeof countersSchema>;
export type Diagram = z.infer<typeof diagramShape>;
export type ChatEntry = z.infer<typeof chatEntrySchema>;
