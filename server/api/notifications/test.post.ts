import { defineHandler } from 'nitro/h3';

/** Sends a test notification to the account's devices. */
export default defineHandler(async event => {
  const { user } = await requireSession(event, { own: true });
  const t = translatorFor(event);
  if (isFrigateReadOnly()) throw httpError(event, 409, 'errors.readOnly');
  const delivered = await sendPush(user.id, {
    // iOS already shows the application's name above the notification.
    title: t('notifications.messages.test.title'),
    body: t('notifications.messages.test.body'),
    url: '/settings/notifications',
    tag: 'test',
  });
  if (!delivered) throw httpError(event, 409, 'errors.pushNotDelivered');
  return { ok: true };
});
