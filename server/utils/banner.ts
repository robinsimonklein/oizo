import { colors } from 'consola/utils';

/** What the startup banner shows. Nothing secret: URLs are shown without credentials nor query string. */
export interface BannerInfo {
  version: string;
  mode: string;
  node: string;
  /** Address the server listens on (`HOST`/`PORT`), absent in dev where Nuxt prints its own. */
  address?: string;
  /** Public address (`OIZO_AUTH_URL`), if set. */
  publicUrl?: string;
  database: string;
  media: string;
  cache: string;
  mqttUrl: string;
  topic: string;
  frigateUrl: string;
  readOnly: boolean;
  readOnlyLocked: boolean;
  model: string;
  modelReady: boolean;
  setupNeeded: boolean;
}

/**
 * An address without what could be secret: credentials (`mqtt://user:password@host`), query string and fragment
 * (tokens). An unreadable address is not shown at all, since it could hold anything.
 */
export const safeUrl = (value: string) => {
  if (!value) return '';
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/$/, '')}`;
  } catch {
    return '(invalid address)';
  }
};

/** The address the server listens on, as Nitro's node server reads it. */
export const listenAddress = (env: NodeJS.ProcessEnv = process.env) => {
  const host = env.NITRO_HOST || env.HOST || '0.0.0.0';
  const port = env.NITRO_PORT || env.PORT || '3000';
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
};

const off = (text: string) => colors.dim(text);

type Row = [label: string, value: string];

/** The banner's rows, in groups. Exported for tests. */
export const bannerRows = (info: BannerInfo): Row[][] => {
  const readOnly = info.readOnly ? `read-only${info.readOnlyLocked ? ' (OIZO_FRIGATE_READ_ONLY)' : ''}` : 'read-write';
  const ready = info.modelReady ? colors.green('ready') : colors.yellow('missing');

  const address: Row[] = [];
  if (info.address) address.push(['Address', colors.cyan(info.address)]);
  if (info.publicUrl) address.push(['Public URL', colors.cyan(safeUrl(info.publicUrl))]);

  const services: Row[] = [
    ['MQTT', info.mqttUrl ? `${safeUrl(info.mqttUrl)} ${off(`→ ${info.topic}`)}` : off('not configured')],
    ['Frigate', info.frigateUrl ? `${safeUrl(info.frigateUrl)} ${off(`· ${readOnly}`)}` : off('not configured')],
    ['Model', `${info.model} ${off('·')} ${ready}`],
  ];
  if (info.setupNeeded) services.push(['Accounts', colors.yellow('none yet, open /setup')]);

  const folders: Row[] = [
    ['Database', info.database],
    ['Media', info.media],
    ['Cache', info.cache],
  ];

  return [address, folders, services].filter(group => group.length);
};

/** The banner's text, for `consola.box`. */
export const bannerMessage = (info: BannerInfo) => {
  const groups = bannerRows(info);
  const width = Math.max(...groups.flat().map(([label]) => label.length));
  const body = groups.map(rows => rows.map(([label, value]) => `${off(label.padEnd(width))}  ${value}`).join('\n'));
  return [...body, off(`Node ${info.node} · ${info.mode}`)].join('\n\n');
};
