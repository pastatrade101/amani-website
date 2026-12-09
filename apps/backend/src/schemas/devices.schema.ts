import { z } from 'zod';

const token = z.string().trim().min(20).max(4096);

export const registerDeviceSchema = z.object({
  token,
  platform: z.enum(['android', 'ios']).default('android'),
  device_name: z.string().trim().max(120).nullish()
});

export const removeDeviceSchema = z.object({ token });
