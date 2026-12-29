/** Takes the place of apps/web/src/lib/platform.ts, so the site's own code works from here. */
import { EXTENSION_HEADER, EXTENSION_VERSION } from '@sealhand/shared';

export const API = `${__SITE__}/api`;
/** Someone may be signed in on the website. The extension must not act for that account. */
export const API_CREDENTIALS: RequestCredentials = 'omit';
export const API_HEADERS: Readonly<Record<string, string>> = {
  [EXTENSION_HEADER]: EXTENSION_VERSION,
};
export const CAN_STREAM_TO_DISK: boolean = false;
export const REPORTS_TAKE_EMAIL: boolean = false;
export const siteOrigin = (): string => __SITE__;
