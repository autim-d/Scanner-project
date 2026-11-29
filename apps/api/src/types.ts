export interface ScannerAuthContext {
  id: string;
  eventId: string;
  name: string;
}

export interface AppBindings {
  Bindings: Cloudflare.Env;
  Variables: {
    scanner: ScannerAuthContext;
  };
}
