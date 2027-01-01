import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { GitHubStore, SyncError, type Connection } from '../src/github.ts'
import type { Project } from '../src/model.ts'

const connection: Connection = { repo: 'student/study.cards', token: 'fake-test-only' }
const base = 'https://api.github.com/repos/' + connection.repo
const file = base + '/contents/nuoji.json'
const metadata = { private: true, visibility: 'private', full_name: connection.repo.toUpperCase() }
const sha = 'a'.repeat(40)
const nextSha = 'b'.repeat(64)
const etag = 'W/"first"'
const json = (data: unknown) => Response.json(data)
const apiError = (status: number, headers = {}) => new Response('private data', { status, headers })
const sample = (): Project[] => [{ id: 'p', name: '期末复习 🧠', categories: [], cards: [] }]
const signal = new AbortController().signal
const failure = (code: SyncError['code']) => (error: unknown) =>
  error instanceof SyncError && error.code === code && !/private data|fake-test-only/.test(error.message)

// Every request is intercepted, including requests beyond the expected sequence.
function intercept(t: TestContext, ...queue: (Response | (() => Response))[]) {
  const calls: { url: string; options: RequestInit; headers: Headers }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push({ url, options, headers: new Headers(options.headers) })
    const reply = queue.shift()
    if (!reply) throw new Error('Unexpected request')
    return typeof reply === 'function' ? reply() : reply
  })
  return calls
}

test('Checks repository privacy even for conditional reads and distinguishes an absent file', async (t) => {
  const content = Buffer.from(JSON.stringify(sample())).toString('base64').replace(/.{16}/g, '$&\n')
  const calls = intercept(
    t,
    json(metadata),
    Response.json({ type: 'file', sha, encoding: 'base64', content }, { headers: { ETag: etag } }),
    json(metadata),
    new Response(null, { status: 304 }),
    json(metadata),
    apiError(404),
  )
  const store = new GitHubStore(connection)
  const first = await store.read(signal)
  assert.deepEqual(first, { sha, etag, projects: sample() })
  assert.equal(await store.read(signal, first!), first)
  assert.equal(await store.read(signal, first!), null)
  assert.deepEqual(
    calls.map((c) => c.url),
    [base, file, base, file, base, file],
  )
  assert.deepEqual(
    calls.map((c) => c.headers.get('if-none-match')),
    [null, null, null, etag, null, etag],
  )
  for (const { options, headers } of calls) {
    assert.equal(options.redirect, 'error')
    assert.equal(options.signal, signal)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(headers.get('authorization'), 'Bearer ' + connection.token)
    assert.equal(options.body, undefined)
  }
  assert.ok(!JSON.stringify(store).includes(connection.token))
})

test('Large file raw fallback is pinned to the blob and ignores untrusted download URLs', async (t) => {
  const projects = sample()
  projects[0].name = '数学🧮'.repeat(110_000)
  const item = {
    type: 'file',
    encoding: 'none',
    content: '',
    sha,
    download_url: 'https://invalid.example/file',
  }
  const calls = intercept(
    t,
    json(metadata),
    Response.json(item, { headers: { etag } }),
    new Response(JSON.stringify(projects)),
  )
  const saved = await new GitHubStore(connection).read(signal)
  assert.deepEqual(saved, { sha, etag, projects })
  assert.equal(calls[2].url, base + '/git/blobs/' + sha)
  assert.equal(calls[2].headers.get('accept'), 'application/vnd.github.raw+json')
  assert.equal(calls[2].options.redirect, 'error')
})

test('Creates without sha and updates against the expected blob, preserving UTF-8 and a stable snapshot', async (t) => {
  const projects = sample()
  projects[0].name += 'λ🚀中文'.repeat(7200)
  const result = { content: { sha: nextSha }, commit: { sha } }
  const calls = intercept(
    t,
    json(metadata),
    Response.json(result, { status: 201 }),
    json(metadata),
    json(result),
  )
  const store = new GitHubStore(connection)
  const added = await store.write(projects, undefined, signal)
  const edited = await store.write(projects, sha, signal)
  assert.deepEqual(added, { projects, sha: nextSha, etag: '' })
  assert.deepEqual(added, edited)
  assert.notEqual(added.projects, projects)
  assert.deepEqual(
    calls.map((c) => [c.options.method, c.url]),
    [
      ['GET', base],
      ['PUT', file],
      ['GET', base],
      ['PUT', file],
    ],
  )
  for (const i of [1, 3]) {
    const { options, headers } = calls[i]
    assert.equal(headers.get('content-type'), 'application/json')
    assert.equal(options.redirect, 'error')
    assert.equal(options.signal, signal)
    const payload = JSON.parse(String(options.body))
    assert.equal(Object.hasOwn(payload, 'sha'), i === 3)
    assert.equal(payload.sha, i === 3 ? sha : undefined)
    assert.equal(Buffer.from(payload.content, 'base64').toString(), JSON.stringify(projects))
    assert.ok(!JSON.stringify(payload).includes(connection.token))
  }
})

test('Rejects unsafe routes, blank credentials, bad local data and malformed sha without sending a request', async (t) => {
  const calls = intercept(t)
  for (const repo of [
    'a/..',
    '../repo',
    'a/.',
    'a/r/evil',
    'a/repo?x',
    'a/%2f',
    'https://example.com/a/b',
    'a/b#x',
  ]) {
    assert.throws(() => new GitHubStore({ ...connection, repo }), failure('invalid'))
  }
  for (const token of [' ', 'first\nsecond'])
    assert.throws(() => new GitHubStore({ ...connection, token }), failure('auth'))
  const store = new GitHubStore(connection)
  await assert.rejects(store.write([], undefined, signal), failure('invalid'))
  await assert.rejects(store.write(sample(), 'bad', signal), failure('invalid'))
  assert.equal(calls.length, 0)
})

test('Stops before file access on public, internal, renamed, redirected or ambiguous targets', async (t) => {
  const refusals = [
    { ...metadata, private: false },
    { ...metadata, visibility: 'public' },
    { ...metadata, visibility: 'internal' },
    { ...metadata, visibility: undefined },
    { ...metadata, full_name: 'other/repo' },
    {},
  ]
  const calls = intercept(
    t,
    ...refusals.flatMap((data) => [json(data), json(data)]),
    Response.redirect('https://invalid.example', 301),
    apiError(404),
  )
  const store = new GitHubStore(connection)
  for (const _ of refusals) {
    await assert.rejects(store.read(signal), failure('private'))
    await assert.rejects(store.write(sample(), sha, signal), failure('private'))
  }
  await assert.rejects(store.write(sample(), sha, signal), failure('private'))
  await assert.rejects(store.read(signal), failure('missing'))
  assert.equal(calls.length, refusals.length * 2 + 2)
  assert.ok(calls.every((c) => c.url === base && c.options.method === 'GET' && !c.options.body))
})

test('Does not retry conflicts, hide permission failures as file absence, or leak server and transport errors', async (t) => {
  const calls = intercept(
    t,
    json(metadata),
    apiError(409),
    json(metadata),
    apiError(422),
    json(metadata),
    apiError(404),
    apiError(401),
    apiError(403),
    apiError(403, { 'x-ratelimit-remaining': '0' }),
    apiError(403, { 'retry-after': '30' }),
    new Response('secondary rate limit', { status: 403 }),
    apiError(429),
    apiError(503),
    () => {
      throw new Error(connection.token + ' private data')
    },
  )
  const store = new GitHubStore(connection)
  await assert.rejects(store.write(sample(), sha, signal), failure('conflict'))
  await assert.rejects(store.write(sample(), undefined, signal), failure('conflict'))
  await assert.rejects(store.write(sample(), sha, signal), failure('missing'))
  for (const code of ['auth', 'auth', 'rate', 'rate', 'rate', 'rate', 'network', 'network'] as const)
    await assert.rejects(store.read(signal), failure(code))
  assert.equal(calls.filter((c) => c.options.method === 'PUT').length, 3)
})

test('Fails on bad JSON, non-files, malformed base64, bad UTF-8, invalid projects and missing update SHA', async (t) => {
  const item = { type: 'file', sha, encoding: 'base64', content: Buffer.from('[]').toString('base64') }
  const bad = [
    new Response('private data'),
    json({ ...item, type: 'dir' }),
    json({ ...item, content: '%' }),
    json({ ...item, encoding: 'none', sha: '../untrusted' }),
    json({ ...item, content: '/w==' }),
    json(item),
  ]
  const calls = intercept(
    t,
    ...bad.flatMap((r) => [json(metadata), r]),
    json(metadata),
    json({ commit: { sha } }),
  )
  const store = new GitHubStore(connection)
  for (const _ of bad) await assert.rejects(store.read(signal), failure('invalid'))
  await assert.rejects(store.write(sample(), sha, signal), failure('invalid'))
  assert.equal(calls.length, 2 * bad.length + 2)
})

test('Aborts before a request or between verification and upload, without exposing custom reasons', async (t) => {
  const controller = new AbortController()
  const calls = intercept(t, () => {
    controller.abort('private data')
    return json(metadata)
  })
  const store = new GitHubStore(connection)
  await assert.rejects(store.read(AbortSignal.abort('private data')), { name: 'AbortError' })
  await assert.rejects(store.write(sample(), sha, controller.signal), { name: 'AbortError' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, base)
})
