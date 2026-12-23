import type { Config } from './env.ts';
import { connect, type Sql } from './db.ts';
import { type BlobStore, supabaseStore } from './storage.ts';

export interface Services {
  readonly sql: Sql;
  readonly blobs: BlobStore;
}

/** One database connection per request. The runtime closes it when the request ends. */
export function services(config: Config): Services {
  return {
    sql: connect(config.DB.connectionString),
    blobs: supabaseStore(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY),
  };
}
