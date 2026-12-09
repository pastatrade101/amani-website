import { connectConfigured, registerSiteAppDevice, removeSiteAppDevice } from '../services/makutano-connect.service';
import { pushTopicsFor } from '../services/site-app-push.service';
import { AppError, sendSuccess } from '../utils/api-response';
import { asyncHandler } from '../utils/async-handler';

/**
 * The Makutano Sites app turning notifications on and off for this phone.
 *
 * The token is handed to Makutano Connect, which keeps it and does the sending
 * (site-app-push.service.ts). What the phone may hear about follows the
 * person's role here, decided again on every sign-in.
 */
export const registerDevice = asyncHandler(async (req, res) => {
  const user = req.user!;
  if (!connectConfigured()) {
    throw new AppError('Notifications are not set up for this website yet.', 409, [{ code: 'not_linked' }]);
  }
  const body = req.body as { token: string; platform: 'android' | 'ios'; device_name?: string | null };
  const device = {
    token: body.token,
    platform: body.platform,
    deviceName: body.device_name ?? null,
    siteUserId: user.sub,
    topics: pushTopicsFor(user.role)
  };
  let topics;
  try {
    ({ topics } = await registerSiteAppDevice(device));
  } catch (error) {
    // An older Connect that doesn't know the mail topic refuses the whole list
    // (422). Register again without it, so the phone still hears everything else.
    if (!(error instanceof AppError && error.statusCode === 422 && device.topics.includes('mail'))) throw error;
    ({ topics } = await registerSiteAppDevice({ ...device, topics: device.topics.filter((t) => t !== 'mail') }));
  }
  return sendSuccess(res, 'Notifications are on.', { topics });
});

/**
 * No session needed: the app also calls this after its session has ended, and
 * the token itself is the proof that this phone is the one being forgotten.
 */
export const removeDevice = asyncHandler(async (req, res) => {
  const { token } = req.body as { token: string };
  const removed = connectConfigured() ? await removeSiteAppDevice(token) : false;
  return sendSuccess(res, 'Notifications are off.', { removed });
});
