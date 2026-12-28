import { z } from "zod";

const id = z.number().int().positive();
const title = z.string().trim().min(1, "Title can't be empty.").max(200, "Title is too long.");

export const credentialsSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,20}$/, "Username must be 3-20 letters, digits or _."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(72, "Password is too long."),
});

export const boardNameSchema = z.object({ name: z.string().trim().min(1, "Name the board.").max(80) });
export const addMemberSchema = z.object({ username: z.string().trim().toLowerCase().min(1) });

export const createCardSchema = z.object({ boardId: id, columnId: id, title });
export const updateCardSchema = z
  .object({ cardId: id, version: id, title: title.optional(), description: z.string().max(5000).optional() })
  .refine((v) => v.title !== undefined || v.description !== undefined, "Nothing to change.");
export const moveCardSchema = z.object({ cardId: id, version: id, columnId: id, afterCardId: id.nullable() });
export const deleteCardSchema = z.object({ cardId: id, version: id });
export const boardIdSchema = id;

/** First error message, for showing to the user. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input.";
}
