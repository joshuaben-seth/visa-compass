/// <reference types="@react-router/dev/vite" />
/// <reference types="vite/client" />

type D1Database = import('@cloudflare/workers-types/index.ts').D1Database;
type D1Result<T = unknown> = import('@cloudflare/workers-types/index.ts').D1Result<T>;
type R2Bucket = import('@cloudflare/workers-types/index.ts').R2Bucket;
type R2ObjectBody = import('@cloudflare/workers-types/index.ts').R2ObjectBody;
type DurableObjectState =
  import('@cloudflare/workers-types/index.ts').DurableObjectState;
type DurableObjectNamespace<
  T extends
    import('@cloudflare/workers-types/index.ts').Rpc.DurableObjectBranded | undefined =
    undefined,
> = import('@cloudflare/workers-types/index.ts').DurableObjectNamespace<T>;
type ExecutionContext = import('@cloudflare/workers-types/index.ts').ExecutionContext;
type SqlStorage = import('@cloudflare/workers-types/index.ts').SqlStorage;
type ExportedHandler<E> = Omit<
  import('@cloudflare/workers-types/index.ts').ExportedHandler<E>,
  'fetch'
> & {
  fetch?: (
    request: Request,
    env: E,
    ctx: ExecutionContext,
  ) => Response | Promise<Response>;
};
interface Body {
  json<T = any>(): Promise<T>;
}
interface RequestInit {
  cf?: import('@cloudflare/workers-types/index.ts').IncomingRequestCfProperties;
}
interface Request {
  cf?: import('@cloudflare/workers-types/index.ts').IncomingRequestCfProperties;
}
interface CacheStorage {
  default: Cache;
}

declare module 'cloudflare:workers' {
  import { CloudflareWorkersModule } from '@cloudflare/workers-types/index.ts';
  export import DurableObject = CloudflareWorkersModule.DurableObject;
}

type DurableObjectStorage =
  import('@cloudflare/workers-types/index.ts').DurableObjectStorage;
type SqlStorageValue = import('@cloudflare/workers-types/index.ts').SqlStorageValue;
type SqlStorageCursor<T extends Record<string, SqlStorageValue>> =
  import('@cloudflare/workers-types/index.ts').SqlStorageCursor<T>;
