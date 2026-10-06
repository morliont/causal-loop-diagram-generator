import { z } from "zod";
import { CAPS } from "@/model/caps";
import { LOOP_LABEL, TEMP_ID } from "@/model/ids";
import { polaritySchema, positionSchema } from "@/model/schema";

const ref = z.string().min(1);
const name = z.string().max(CAPS.nameLength);
const description = z.string().max(CAPS.descriptionLength);
const explanation = z.string().max(CAPS.explanationLength);

/** Domain edit commands, shared by manual edits, AI batches and the AI tool contract. */
export const commandSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("addVariable"),
    tempId: z.string().regex(TEMP_ID).optional(),
    name,
    description: description.optional(),
  }),
  z.object({
    op: z.literal("updateVariable"),
    variable: ref,
    name: name.optional(),
    description: description.optional(),
  }),
  z.object({ op: z.literal("removeVariable"), variable: ref }),
  z.object({
    op: z.literal("addLink"),
    from: ref,
    to: ref,
    polarity: polaritySchema,
    delay: z.boolean().optional(),
    explanation: explanation.optional(),
  }),
  z.object({
    op: z.literal("updateLink"),
    link: ref,
    polarity: polaritySchema.optional(),
    delay: z.boolean().optional(),
    explanation: explanation.optional(),
  }),
  z.object({ op: z.literal("removeLink"), link: ref }),
  z.object({
    op: z.literal("nameLoop"),
    loop: z.union([z.string().regex(LOOP_LABEL), z.array(ref).min(2)]),
    name: z.string().min(1).max(CAPS.loopNameLength),
  }),
  z.object({ op: z.literal("setContext"), text: z.string().max(CAPS.contextLength) }),
  z.object({ op: z.literal("setTitle"), title: z.string().min(1).max(CAPS.titleLength) }),
  z.object({ op: z.literal("moveVariable"), variable: ref, position: positionSchema }),
  z.object({ op: z.literal("setLinkBend"), link: ref, bend: z.number().min(-1).max(1) }),
]);

export type Command = z.infer<typeof commandSchema>;
