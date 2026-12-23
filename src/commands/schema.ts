import { z } from "zod";
import { CAPS } from "@/model/caps";
import { LOOP_LABEL, TEMP_ID, VARIABLE_REF } from "@/model/ids";
import { linkIdSchema, polaritySchema, positionSchema } from "@/model/schema";

/** A variable id or a temp id. Strict patterns keep keys like "__proto__" out. */
const variableRef = z.string().regex(VARIABLE_REF);
const linkRef = linkIdSchema;
const name = z.string().max(CAPS.nameLength);
const description = z.string().max(CAPS.descriptionLength);
const explanation = z.string().max(CAPS.explanationLength);

/** The commands an AI may send: everything except layout (`moveVariable`, `setLinkBend`). */
export const aiCommandSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("addVariable"),
    tempId: z.string().regex(TEMP_ID).optional(),
    name,
    description: description.optional(),
  }),
  z.object({
    op: z.literal("updateVariable"),
    variable: variableRef,
    name: name.optional(),
    description: description.optional(),
  }),
  z.object({ op: z.literal("removeVariable"), variable: variableRef }),
  /**
   * #72: pin a variable so assistant batches cannot change or remove it. The model may
   * only do this when the person asks for it in so many words; the same commands serve
   * the editor's inspector toggle.
   */
  z.object({ op: z.literal("lockVariable"), variable: variableRef }),
  z.object({ op: z.literal("unlockVariable"), variable: variableRef }),
  z.object({
    op: z.literal("addLink"),
    from: variableRef,
    to: variableRef,
    polarity: polaritySchema,
    delay: z.boolean().optional(),
    explanation: explanation.optional(),
  }),
  z.object({
    op: z.literal("updateLink"),
    link: linkRef,
    polarity: polaritySchema.optional(),
    delay: z.boolean().optional(),
    explanation: explanation.optional(),
  }),
  z.object({ op: z.literal("removeLink"), link: linkRef }),
  z.object({
    op: z.literal("updateLoop"),
    loop: z.union([z.string().regex(LOOP_LABEL), z.array(variableRef).min(2).max(CAPS.variables)]),
    /** An empty text clears the name or description. At least one must be given. */
    name: z.string().max(CAPS.loopNameLength).optional(),
    description: description.optional(),
  }),
  z.object({ op: z.literal("setContext"), text: z.string().max(CAPS.contextLength) }),
  z.object({ op: z.literal("setTitle"), title: z.string().min(1).max(CAPS.titleLength) }),
]);

/** Domain edit commands, shared by manual edits, AI batches and the AI tool contract. */
export const commandSchema = z.discriminatedUnion("op", [
  ...aiCommandSchema.options,
  z.object({ op: z.literal("moveVariable"), variable: variableRef, position: positionSchema }),
  z.object({ op: z.literal("setLinkBend"), link: linkRef, bend: z.number().min(-1).max(1) }),
]);

export type Command = z.infer<typeof commandSchema>;
