/** Where this code runs. The browser extension's build puts its own file in place of this one. */
export const API = '/api';
export const API_CREDENTIALS: RequestCredentials = 'same-origin';
export const API_HEADERS: Readonly<Record<string, string>> = {};

/** Extensions cannot have the helper that writes a download to disk while it is being made. */
export const CAN_STREAM_TO_DISK: boolean = true;

/** The extension collects no contact details. Whoever wants an answer can report on the website. */
export const REPORTS_TAKE_EMAIL: boolean = true;

/** The start of every link we hand out. */
export const siteOrigin = (): string => window.location.origin;
