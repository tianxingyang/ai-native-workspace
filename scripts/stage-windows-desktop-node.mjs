import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

/** Extract only the needed ZIP entries using Windows' bundled bsdtar, not a
 * PowerShell module whose import path may target a different .NET runtime. */
export async function stageWindowsDesktopNode({ zip, version, expectedNodeSha256, runtime,
  systemRoot = process.env.SystemRoot, spawn = spawnSync }) {
  if (!systemRoot || !isAbsolute(systemRoot)) throw new Error('Cannot locate Windows system tar.exe: SystemRoot is missing or invalid');
  const parent = await realpath(dirname(resolve(zip)));
  const stage = await mkdtemp(join(parent, 'node-extract-'));
  try {
    const archiveRoot = `node-v${version}-win-x64`;
    const nodeMember = `${archiveRoot}/node.exe`;
    const licenseMember = `${archiveRoot}/LICENSE`;
    const result = spawn(join(systemRoot, 'System32', 'tar.exe'),
      ['-xf', resolve(zip), '-C', stage, nodeMember, licenseMember],
      { stdio: 'inherit', windowsHide: true, shell: false });
    if (result.error) throw new Error('Node extraction could not start Windows system tar.exe', { cause: result.error });
    if (result.status !== 0) throw new Error(`Node extraction failed: Windows system tar.exe ${result.signal ? `terminated by ${result.signal}` : `exited with status ${String(result.status)}`}`);

    const node = join(stage, archiveRoot, 'node.exe');
    const license = join(stage, archiveRoot, 'LICENSE');
    const nodeStat = await lstat(node).catch(error => { throw new Error('Node extraction did not produce node.exe', { cause: error }); });
    const licenseStat = await lstat(license).catch(error => { throw new Error('Node extraction did not produce LICENSE', { cause: error }); });
    if (!nodeStat.isFile() || !licenseStat.isFile() || !licenseStat.size) throw new Error('Node extraction did not produce regular runtime files');
    if (createHash('sha256').update(await readFile(node)).digest('hex') !== expectedNodeSha256) throw new Error('Extracted Node checksum mismatch');
    await mkdir(runtime, { recursive: true });
    await cp(node, join(runtime, 'node.exe'));
    await cp(license, join(runtime, 'NODE-LICENSE.txt'));
  } finally {
    const canonicalStage = await realpath(stage);
    if (dirname(canonicalStage) !== parent || !basename(canonicalStage).startsWith('node-extract-')) {
      throw new Error('Unsafe temporary Node extraction directory; refusing cleanup');
    }
    await rm(canonicalStage, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
  }
}
