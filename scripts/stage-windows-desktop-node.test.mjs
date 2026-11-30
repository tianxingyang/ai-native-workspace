import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { stageWindowsDesktopNode } from './stage-windows-desktop-node.mjs';

const version = '24.22.2';
const root = `node-v${version}-win-x64`;
const bytes = 'fake test binary';
const expectedNodeSha256 = createHash('sha256').update(bytes).digest('hex');
const missing = path => assert.rejects(lstat(path), { code: 'ENOENT' });

async function fixture(t) {
  const parent = await realpath(tmpdir());
  const workspace = await mkdtemp(join(parent, "coseat native tar's test-"));
  t.after(async () => {
    const actual = await realpath(workspace);
    assert.equal(dirname(actual), parent);
    assert.ok(basename(actual).startsWith("coseat native tar's test-"));
    await rm(actual, { recursive: true, force: true });
  });
  const downloads = join(workspace, 'downloads');
  const zip = join(downloads, root + '.zip');
  await mkdir(downloads);
  await writeFile(zip, 'test fixture');
  return { version, expectedNodeSha256, zip, downloads, systemRoot: join(workspace, 'Windows'),
    runtime: join(workspace, 'runtime') };
}

function writeExtracted(stage, { node = bytes, license = 'fake upstream license' } = {}) {
  mkdirSync(join(stage, root));
  writeFileSync(join(stage, root, 'node.exe'), node);
  if (license !== null) writeFileSync(join(stage, root, 'LICENSE'), license);
}

test('stage pinned members through the absolute system tar path with no PowerShell or shell interpolation', async t => {
  const config = await fixture(t);
  await stageWindowsDesktopNode({ ...config, spawn(exe, args, options) {
    assert.equal(exe, join(config.systemRoot, 'System32', 'tar.exe'));
    assert.deepEqual(args.slice(0, 3), ['-xf', config.zip, '-C']);
    assert.equal(dirname(args[3]), config.downloads);
    assert.deepEqual(args.slice(4), [`${root}/node.exe`, `${root}/LICENSE`]);
    assert.equal(options.shell, false);
    writeExtracted(args[3]);
    return { status: 0 };
  } });
  assert.equal(await readFile(join(config.runtime, 'node.exe'), 'utf8'), bytes);
  assert.equal(await readFile(join(config.runtime, 'NODE-LICENSE.txt'), 'utf8'), 'fake upstream license');
  assert.deepEqual(await readdir(config.downloads), [basename(config.zip)]);
});

test('reports launch errors and cleans the staging directory', async t => {
  const config = await fixture(t);
  const cause = new Error('test spawn error');
  await assert.rejects(stageWindowsDesktopNode({ ...config, spawn: () => ({ status: null, error: cause }) }),
    { message: 'Node extraction could not start Windows system tar.exe', cause });
  assert.deepEqual(await readdir(config.downloads), [basename(config.zip)]);
  await missing(config.runtime);
});

test('nonzero exit never promotes an already-extracted binary or license', async t => {
  const config = await fixture(t);
  await assert.rejects(stageWindowsDesktopNode({ ...config, spawn(_exe, args) {
    writeExtracted(args[3]);
    return { status: 2 };
  } }), /Windows system tar\.exe exited with status 2/);
  assert.deepEqual(await readdir(config.downloads), [basename(config.zip)]);
  await missing(config.runtime);
});

test('a zero exit is insufficient when a pinned file is missing or hash mismatches', async t => {
  const config = await fixture(t);
  await assert.rejects(stageWindowsDesktopNode({ ...config, spawn(_exe, args) {
    writeExtracted(args[3], { license: null });
    return { status: 0 };
  } }), /did not produce LICENSE/);
  await assert.rejects(stageWindowsDesktopNode({ ...config, spawn(_exe, args) {
    writeExtracted(args[3], { node: 'wrong binary' });
    return { status: 0 };
  } }), /Extracted Node checksum mismatch/);
  assert.deepEqual(await readdir(config.downloads), [basename(config.zip)]);
  await missing(config.runtime);
});
