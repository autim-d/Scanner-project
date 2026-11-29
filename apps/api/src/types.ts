export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface ScannerAuthContext {
  id: string;
  eventId: string;
  name: string;
}

export interface AppBindings {
  Bindings: Cloudflare.Env & {
    RL_GLOBAL?: RateLimitBinding;
    RL_AUTH_FAIL?: RateLimitBinding;
    RL_SYNC?: RateLimitBinding;
  };
  Variables: {
    scanner: ScannerAuthContext;
  };
}
