const MB = 1024 * 1024;
const HOUR = 60 * 60;

export const LIMITS = {
  /** Ciphertext is uploaded in parts of this size so an interrupted upload can resume. */
  partBytes: 5 * MB,
  jsonBodyBytes: 64 * 1024,
  anonymous: { fileBytes: 25 * MB, maxAgeSeconds: 24 * HOUR },
  /** Anyone can send to an inbox, so it keeps the smaller size but the longer time. */
  inbox: { fileBytes: 25 * MB, maxAgeSeconds: 7 * 24 * HOUR },
  account: { fileBytes: 50 * MB, maxAgeSeconds: 7 * 24 * HOUR },
} as const;
