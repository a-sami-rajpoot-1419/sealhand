import { sitePattern } from './site-pattern.ts';

export const SITE_PATTERN = sitePattern(__SITE__);
export const SITE_ACCESS = { origins: [`${SITE_PATTERN}/*`] };
