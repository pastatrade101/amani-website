import { z } from 'zod';
const roleSchema = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Choose a role.');
const optionalUrl = z.union([z.string().url(), z.literal('')]).optional().nullable();

export const userCreateSchema = z.object({
  full_name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional().nullable(),
  avatar_url: optionalUrl,
  role: roleSchema.default('viewer'),
  is_active: z.coerce.boolean().default(true)
});

export const userUpdateSchema = userCreateSchema
  .omit({ password: true })
  .extend({
    password: z.string().min(8).optional()
  })
  .partial();

export const userStatusSchema = z.object({
  is_active: z.coerce.boolean()
});

export const userPasswordSchema = z.object({
  password: z.string().min(8)
});

export const inviteCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  full_name: z.string().trim().max(120).optional().nullable(),
  role: roleSchema,
  note: z.string().trim().max(500).optional().nullable(),
  send_email: z.coerce.boolean().default(false),
  origin: z.string().max(200).optional()
});

export const inviteResendSchema = z.object({
  send_email: z.coerce.boolean().default(false),
  origin: z.string().max(200).optional()
});

export const inviteAcceptSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter your name.').max(120),
  password: z.string().min(10, 'Use at least 10 characters.').max(200),
  phone: z.string().trim().max(40).optional().nullable()
});
