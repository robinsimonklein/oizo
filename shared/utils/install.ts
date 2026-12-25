/** iPhone, iPad or iPod. An iPad presents itself as a Mac, which has no touch screen. */
export const isIosDevice = (userAgent: string, touchPoints = 0) =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);

/** The browser another application opens its links in (messages, social networks): it cannot install anything. */
const isInAppBrowser = (userAgent: string, ios: boolean) =>
  /FBAN|FBAV|Instagram|LinkedInApp|Snapchat|musical_ly|Line\/|GSA\//.test(userAgent) ||
  // A plain web view: marked as such on Android, without Safari's name on iOS.
  (ios ? !/Safari\//.test(userAgent) : /; wv\)/.test(userAgent));

/**
 * How a phone or tablet installs Oizo: from the share menu (`ios`, the same in every browser since iOS 16.4), from the
 * browser's menu (`android`), or only once opened in the real browser (`ios-in-app`, `android-in-app`). Null on a
 * computer, where it is not offered.
 */
export type InstallGuide = 'ios' | 'android' | 'ios-in-app' | 'android-in-app';

export const installGuide = (userAgent: string, touchPoints = 0): InstallGuide | null => {
  const ios = isIosDevice(userAgent, touchPoints);
  if (!ios && !/Android/.test(userAgent)) return null;
  const system = ios ? 'ios' : 'android';
  return isInAppBrowser(userAgent, ios) ? `${system}-in-app` : system;
};
