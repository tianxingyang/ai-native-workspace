/** VIT-115: a read-only, project-scoped recall slice. Nothing calls it by default. */
export interface ProjectScope {
  readonly workspaceId: string;
  readonly projectId: string;
  readonly authorizationRevision: number;
}
export interface MemoryRef {
  readonly id: string;
  readonly revision: number;
}
export interface ProjectDecision extends MemoryRef {
  readonly text: string;
}
export interface RecallAuthority<Caller> {
  /** Server-side permission check. Caller comes from the control plane, not OV. */
  currentScope(caller: Caller, signal: AbortSignal): Promise<ProjectScope | null>;
  /** In one current snapshot, recheck the exact scope and read only confirmed,
   * current, still-readable decisions. Return null on lost or changed scope.
   * When called with no refs it must still check the scope. */
  resolveCurrent(caller: Caller, scope: ProjectScope, refs: readonly MemoryRef[],
    signal: AbortSignal): Promise<readonly ProjectDecision[] | null>;
}
export type RecallResult =
  | { readonly status: 'denied' | 'unavailable'; readonly decisions: readonly [] }
  | { readonly status: 'ok'; readonly decisions: readonly ProjectDecision[] };

type Fetch = (url: URL, init: RequestInit) => Promise<Response>;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FILE = /^([a-z0-9][a-z0-9_-]{0,63})\.r([1-9][0-9]{0,14})\.md$/;
const LIMIT = 8;
const MAX_BODY = 128 * 1024;

function validId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value) && !/[\r\n]/.test(value);
}
function prefixFor(scope: ProjectScope): string {
  if (!validId(scope.workspaceId) || !validId(scope.projectId) || !Number.isSafeInteger(scope.authorizationRevision) || scope.authorizationRevision < 1) throw new Error('invalid_memory_scope');
  return 'viking://resources/coseat/' + scope.workspaceId + '/projects/' + scope.projectId;
}
const key = (ref: MemoryRef) => ref.id + ':' + ref.revision;

async function readBounded(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw new Error('memory_backend_unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY) throw new Error('memory_response_too_large');
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    // Do not let cleanup obscure the original result.
    void reader.cancel().catch(() => {});
  }
}

export class OpenVikingProjectRecall<Caller> {
  readonly #endpoint: URL;
  readonly #apiKey: string;
  constructor(baseUrl: string, apiKey: string,
    private readonly authority: RecallAuthority<Caller>, private readonly fetcher: Fetch = fetch,
    private readonly timeoutMs = 2500) {
    const url = new URL(baseUrl);
    const loopback = ['127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || !apiKey.trim() || /[\r\n]/.test(apiKey)
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000) {
      throw new Error('invalid_memory_backend_configuration');
    }
    this.#apiKey = apiKey;
    this.#endpoint = new URL('/api/v1/search/find', url);
  }

  /** query must be approved for this backend by the caller. No transcript imports. */
  async recall(caller: Caller, query: string, signal: AbortSignal): Promise<RecallResult> {
    signal.throwIfAborted();
    if (typeof query !== 'string' || !query.trim() || query.length > 512) throw new Error('invalid_memory_query');
    const rawScope = await this.authority.currentScope(caller, signal);
    signal.throwIfAborted();
    if (!rawScope) return { status: 'denied', decisions: [] };
    const scope = Object.freeze({ workspaceId: rawScope.workspaceId, projectId: rawScope.projectId,
      authorizationRevision: rawScope.authorizationRevision });
    const prefix = prefixFor(scope);
    const refs = new Map<string, MemoryRef>();
    let available = false;
    const ioSignal = AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]);
    try {
      const payload = await readBounded(await this.fetcher(new URL(this.#endpoint), {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': this.#apiKey },
        signal: ioSignal,
        body: JSON.stringify({ query, target_uri: prefix, limit: LIMIT, context_type: 'resource', level: 2, read_content: false }),
      })) as { status?: unknown; result?: { resources?: unknown } } | null;
      ioSignal.throwIfAborted();
      if (payload?.status !== 'ok' || !Array.isArray(payload.result?.resources)
        || payload.result.resources.length > LIMIT) throw new Error('invalid_memory_response');
      for (const hit of payload.result.resources) {
        if (hit?.context_type !== 'resource' || hit.level !== 2 || typeof hit.uri !== 'string'
          || !hit.uri.startsWith(prefix + '/')) continue;
        const leaf = hit.uri.slice(prefix.length + 1);
        if (/[\r\n]/.test(leaf)) continue;
        const match = FILE.exec(leaf);
        if (!match?.[1]) continue;
        const ref = Object.freeze({ id: match[1], revision: Number(match[2]) });
        refs.set(key(ref), ref);
      }
      available = true;
    } catch {
      // Never echo backend bodies/URLs/credentials or turn a timeout into a hit.
      signal.throwIfAborted();
    }
    const current = await this.authority.resolveCurrent(caller, scope,
      Object.freeze(available ? [...refs.values()] : []), signal);
    signal.throwIfAborted();
    if (!current) return { status: 'denied', decisions: [] };
    if (!available) return { status: 'unavailable', decisions: [] };
    const decisions = new Map<string, ProjectDecision>();
    for (const entry of current) {
      const ref = refs.get(key(entry));
      if (!ref || entry.id !== ref.id || entry.revision !== ref.revision
        || typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > 800) continue;
      decisions.set(key(entry), Object.freeze({ ...ref, text: entry.text }));
    }
    return { status: 'ok', decisions: Object.freeze([...refs.keys()].flatMap(id => {
      const decision = decisions.get(id);
      return decision ? [decision] : [];
    })) };
  }
}
