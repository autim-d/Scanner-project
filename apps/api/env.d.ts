/// <reference types="@cloudflare/workers-types" />
/// <reference types="@cloudflare/vitest-plugin/types" />

import type { D1Migration } from '@cloudflare/vitest-plugin';

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ADMIN_SECRET?: string;
      DASHBOARD_ORIGIN?: string;
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
