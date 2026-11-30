import assert from 'node:assert/strict';
import test from 'node:test';
import { OpenVikingProjectRecall, type RecallAuthority } from '../src/control/openviking-project-recall.js';

const scope = { workspaceId: 'studio', projectId: 'samples', authorizationRevision: 1 };
const root = 'viking://resources/coseat/studio/projects/samples';
const active = () => new AbortController().signal;
const hits = (uris: string[]) => Response.json({ status: 'ok', result: {
  resources: uris.map(uri => ({ uri, context_type: 'resource', level: 2, text: 'backend text is not authoritative' })),
  memories: [{ uri: 'viking://user/private/memories/nope.md' }],
} });
const fixture = (): RecallAuthority<string> => ({
  async currentScope() { return scope; },
  async resolveCurrent(_caller, _scope, refs) {
    return refs.filter(r => r.id === 'handoff' && r.revision === 2)
      .map(r => ({ ...r, text: 'Approved synthetic handoff.' }));
  },
});
const service = (authority: RecallAuthority<string>, fetcher: ConstructorParameters<typeof OpenVikingProjectRecall<string>>[3]) =>
  new OpenVikingProjectRecall('http://127.0.0.1:1933', 'fixture-token', authority, fetcher);

test('two authorized members reuse one project decision without trusting Viking text', async () => {
  const requests: unknown[] = [];
  const gateway = service(fixture(), async (url, init) => {
    assert.equal(url.toString(), 'http://127.0.0.1:1933/api/v1/search/find');
    assert.equal(init.redirect, 'error');
    requests.push(JSON.parse(String(init.body)));
    return hits([root + '/handoff.r2.md', root + '/handoff.r2.md']);
  });
  const expected = { status: 'ok', decisions: [{ id: 'handoff', revision: 2, text: 'Approved synthetic handoff.' }] };
  assert.deepEqual(await gateway.recall('agent-one', 'what did we decide?', active()), expected);
  assert.deepEqual(await gateway.recall('agent-two', 'what did we decide?', active()), expected);
  assert.deepEqual(requests[0], { query: 'what did we decide?', target_uri: root, limit: 8,
    context_type: 'resource', level: 2, read_content: false });
  assert.equal(requests.length, 2);
});

test('filters cross-project, escaped paths and stale or unconfirmed evidence', async () => {
  const authority = fixture();
  const original = authority.resolveCurrent;
  authority.resolveCurrent = async (caller, s, refs, signal) => {
    assert.deepEqual(refs, [{ id: 'handoff', revision: 1 }, { id: 'guess', revision: 2 }, { id: 'handoff', revision: 2 }]);
    return [...(await original(caller, s, refs, signal) ?? []), { id: 'unexpected', revision: 2, text: 'ignore' }];
  };
  const gateway = service(authority, async () => hits([
    root + '-other/handoff.r2.md', root + '/%2e%2e/handoff.r2.md', root + '/handoff.r2.md?x=1',
    root + '/handoff.r1.md', root + '/guess.r2.md', root + '/handoff.r2.md',
    'viking://resources/coseat/other/projects/samples/handoff.r2.md', root + '/handoff.r2.md\n',
  ]));
  assert.deepEqual(await gateway.recall('agent-one', 'handoff', active()),
    { status: 'ok', decisions: [{ id: 'handoff', revision: 2, text: 'Approved synthetic handoff.' }] });
});

test('checks authorization before transmitting a query', async () => {
  const gateway = service({ ...fixture(), async currentScope() { return null; } },
    async () => { assert.fail('denied recall must not call OpenViking'); });
  assert.deepEqual(await gateway.recall('outsider', 'handoff', active()), { status: 'denied', decisions: [] });
});

test('drops evidence when access is lost while the backend is responding', async () => {
  let authorizationRevision = 1;
  const gateway = service({ ...fixture(), async resolveCurrent(_caller, seen) {
    assert.equal(seen.authorizationRevision, 1);
    return seen.authorizationRevision === authorizationRevision ? [{id: 'handoff', revision: 2, text: 'must not leak'}] : null;
  } }, async () => {
    authorizationRevision = 2;
    return hits([root + '/handoff.r2.md']);
  });
  assert.deepEqual(await gateway.recall('agent-one', 'handoff', active()), { status: 'denied', decisions: [] });
});

test('distinguishes empty results from non-2xx, malformed and oversized responses', async () => {
  const expected = { status: 'unavailable', decisions: [] };
  for (const make of [
    () => new Response('sensitive error body', { status: 503 }), () => new Response('not JSON'),
    () => new Response('x'.repeat(128 * 1024 + 1)),
    () => Response.json({ status: 'ok', result: { resources: Array(9).fill(null) } }),
  ]) {
    assert.deepEqual(await service(fixture(), async () => make()).recall('agent-one', 'handoff', active()), expected);
  }
  assert.deepEqual(await service(fixture(), async () => hits([])).recall('agent-one', 'handoff', active()),
    { status: 'ok', decisions: [] });
});

test('invalid scope cannot cause a broad search; remote HTTP configuration is rejected', async () => {
  const gateway = service({ ...fixture(), async currentScope() {
    return { ...scope, projectId: '../elsewhere' };
  } }, async () => { assert.fail('invalid scope must not call OpenViking'); });
  await assert.rejects(gateway.recall('agent-one', 'handoff', active()), /invalid_memory_scope/);
  assert.throws(() => new OpenVikingProjectRecall('http://example.invalid', 'fixture-token', fixture()),
    /invalid_memory_backend_configuration/);
  assert.doesNotMatch(JSON.stringify(gateway), /fixture-token/);
});

test('propagates caller cancellation and treats provider timeout as unavailable', async () => {
  const controller = new AbortController();
  const gateway = service(fixture(), async () => {
    controller.abort();
    return hits([root + '/handoff.r2.md']);
  });
  await assert.rejects(gateway.recall('agent-one', 'handoff', controller.signal), { name: 'AbortError' });
  const timed = new OpenVikingProjectRecall('http://127.0.0.1:1933', 'fixture-token', fixture(),
    async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
      return hits([root + '/handoff.r2.md']);
    }, 2);
  assert.deepEqual(await timed.recall('agent-one', 'handoff', active()), { status: 'unavailable', decisions: [] });
});
