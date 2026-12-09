import { frigateEndpoint } from './frigate';

/** go2rtc's MSE websocket, exposed by Frigate. The go2rtc stream carries the camera's name. */
export const liveStreamUrl = (frigateUrl: string, camera: string) => {
  if (!frigateUrl) return undefined;
  const url = frigateEndpoint(frigateUrl, 'live/mse/api/ws');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('src', camera);
  return url.toString();
};
