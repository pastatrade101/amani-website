import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { supabase } from '../config/supabase';
import { AppError } from '../utils/api-response';
import type { AuthTokenPayload } from '../types';

type Standing = { role: string; active: boolean; at: number };

/**
 * Each admin's current role and status, re-read at most every 30 seconds, so
 * a deactivated, deleted or re-roled user loses access within half a minute
 * instead of keeping it until the token expires.
 */
const STANDING_TTL_MS = 30_000;
const standing = new Map<string, Standing>();

export const forgetAdminStanding = (id?: string) => {
  if (id) standing.delete(id);
  else standing.clear();
};

const currentStanding = async (id: string): Promise<Standing | null> => {
  const cached = standing.get(id);
  if (cached && Date.now() - cached.at < STANDING_TTL_MS) return cached;

  const { data, error } = await supabase.from('admin_users').select('role,is_active,deleted_at').eq('id', id).maybeSingle();
  // A database hiccup must not lock everyone out: fall back to the token.
  if (error) return cached ?? null;
  const next: Standing = data
    ? { role: String(data.role), active: Boolean(data.is_active) && !data.deleted_at, at: Date.now() }
    : { role: '', active: false, at: Date.now() };
  standing.set(id, next);
  return next;
};

export const authenticate = (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;

  if (!header?.startsWith('Bearer ')) {
    return next(new AppError('Authentication token is required.', 401));
  }

  let payload: AuthTokenPayload;
  try {
    payload = jwt.verify(header.split(' ')[1], env.JWT_SECRET) as AuthTokenPayload;
  } catch {
    return next(new AppError('Invalid or expired authentication token.', 401));
  }

  // Trip-portal sessions share the secret but carry no admin id.
  if (typeof payload?.sub !== 'string') return next(new AppError('Invalid or expired authentication token.', 401));

  currentStanding(payload.sub)
    .then((now) => {
      if (now && !now.active) return next(new AppError('Your CMS access has been turned off. Ask an admin.', 401));
      req.user = now ? { ...payload, role: now.role } : payload;
      return next();
    })
    .catch(() => {
      req.user = payload;
      next();
    });
};

/**
 * Attaches `req.user` when a valid token is present, but never blocks the
 * request when it is absent or invalid. Used for public endpoints that behave
 * differently for authenticated admins (e.g. admin-created bookings).
 */
export const optionalAuthenticate = (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;

  if (header?.startsWith('Bearer ')) {
    try {
      const token = header.split(' ')[1];
      req.user = jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
    } catch {
      // Ignore invalid tokens on optional routes — treat as anonymous.
    }
  }

  return next();
};
