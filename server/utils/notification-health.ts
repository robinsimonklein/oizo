import { getSettings } from './settings';
import { brokerStatus } from './mqtt';
import { checkFrigate } from './frigate';
import { translator } from './i18n';
import type { NotificationDraft } from './notification-rules';

/** An outage is only reported after this delay, so as not to alert on a restart or a brief cut. */
const GRACE = 10 * 60 * 1000;
/** Frigate is only queried from time to time. */
const FRIGATE_EVERY = 5 * 60 * 1000;

const since = new Map<string, number>();
let lastFrigateCheck = 0;
let frigateDown = false;

// Process memory: after a restart, the grace period starts over.
const track = (name: string, down: boolean, now: Date, message: string): NotificationDraft | null => {
  if (!down) {
    since.delete(name);
    return null;
  }
  const start = since.get(name) ?? now.getTime();
  since.set(name, start);
  if (now.getTime() - start < GRACE) return null;
  // One alert per outage, whatever its duration.
  return {
    type: 'health',
    key: `health:${name}:${new Date(start).toISOString()}`,
    url: '/settings/about',
    render: locale => {
      const t = translator(locale);
      return { title: t(`notifications.messages.${message}.title`), body: t(`notifications.messages.${message}.body`) };
    },
  };
};

/** Current outages: MQTT broker cut, Frigate unreachable. */
export const checkHealth = async (now: Date): Promise<NotificationDraft[]> => {
  const { mqttUrl, frigateUrl } = getSettings();
  const drafts: (NotificationDraft | null)[] = [];

  if (mqttUrl) {
    drafts.push(track('mqtt', brokerStatus().state === 'error', now, 'mqttDown'));
  }

  if (frigateUrl) {
    if (now.getTime() - lastFrigateCheck >= FRIGATE_EVERY) {
      lastFrigateCheck = now.getTime();
      frigateDown = !(await checkFrigate(frigateUrl)).ok;
    }
    drafts.push(track('frigate', frigateDown, now, 'frigateDown'));
  }

  return drafts.filter(draft => draft !== null);
};
