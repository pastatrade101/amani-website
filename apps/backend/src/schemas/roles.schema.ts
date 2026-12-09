import { z } from 'zod';

const keys = z.array(z.string().min(3).max(60)).max(400);

export const roleParamsSchema = z.object({ role: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/) });

export const roleCreateSchema = z.object({
  name: z.string().trim().min(2, 'Give the role a name.').max(60),
  description: z.string().trim().max(300).optional().nullable(),
  permissions: keys.default([])
});

export const roleUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    description: z.string().trim().max(300).optional().nullable(),
    permissions: keys.optional()
  })
  .refine((body) => body.name !== undefined || body.description !== undefined || body.permissions !== undefined, 'Nothing to save.');
