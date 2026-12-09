import { defineHandler } from 'nitro/h3';

/** Sends a test notification to the account's devices. */
export default defineHandler(async event => {
  const { user } = await requireSession(event);
  const t = translatorFor(event);
  if (isFrigateReadOnly()) throw httpError(event, 409, 'errors.readOnly');
  const delivered = await sendPush(user.id, {
    title: 'Oizo',
    body: t('notifications.messages.test'),
    url: '/settings/notifications',
    tag: 'test',
  });
  if (!delivered) throw httpError(event, 409, 'errors.pushNotDelivered');
  return { ok: true };
});
