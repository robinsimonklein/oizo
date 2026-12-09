import { defineHandler } from 'nitro/h3';

export default defineHandler(async event => {
  const { user } = await requireSession(event);
  return preferenceOf(user.id);
});
