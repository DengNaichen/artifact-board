#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wranglerBin = join(root, 'node_modules', '.bin', 'wrangler');

function run(cmd, args, env = process.env) {
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit', env });
}

function capture(cmd, args) {
  return execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim();
}

function checkPublicRepoHygiene() {
  const wranglerRaw = readFileSync(join(root, 'wrangler.jsonc'), 'utf8');
  if (!wranglerRaw.includes('"00000000000000000000000000000000"')) {
    throw new Error('wrangler.jsonc must keep the all-zero placeholder OAUTH_KV id.');
  }
  if (!wranglerRaw.includes('"00000000-0000-0000-0000-000000000000"')) {
    throw new Error('wrangler.jsonc must keep the all-zero placeholder D1 database_id.');
  }
  if (/OAUTH_ISSUER/.test(wranglerRaw)) {
    throw new Error('wrangler.jsonc must not embed a production OAUTH_ISSUER.');
  }

  const tracked = capture('git', ['ls-files']).split('\n').filter(Boolean);
  const forbidden = [
    /^wrangler\.production\.jsonc$/,
    /^deploy-production$/,
    /^\.codex\/config\.toml$/,
    /^\.dev\.vars/,
    /^\.env(\.|$)/,
  ];
  for (const file of tracked) {
    if (forbidden.some(pattern => pattern.test(file))) {
      throw new Error(`Refusing tracked local/private file in public repo: ${file}`);
    }
  }
  console.log('public-repo-hygiene: OK');
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

async function waitForHealth(url, child, getLogs, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev exited early (${child.exitCode}):\n${getLogs()}`);
    }
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}/api/health:\n${getLogs()}`);
}

async function stopChild(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise(resolveStop => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
      resolveStop();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolveStop();
    });
  });
}

function runPluginChecks() {
  try {
    execFileSync('python3', ['--version'], { stdio: 'ignore' });
  } catch {
    console.log('plugin-check: skipped (python3 unavailable)');
    return;
  }
  run('python3', ['scripts/plugin.py']);
  let hasYaml = false;
  try {
    execFileSync('python3', ['-c', 'import yaml'], { stdio: 'ignore' });
    hasYaml = true;
  } catch {}
  if (hasYaml) {
    run('python3', ['scripts/test_plugin.py']);
  } else {
    console.log('plugin-unit-tests: skipped (PyYAML not installed in current python3)');
  }
}

async function main() {
  checkPublicRepoHygiene();
  run('node', ['scripts/validate-harness.mjs']);
  run('node', ['scripts/render-codeowners.mjs', '--check']);
  run('node', ['scripts/write-scope-guard.mjs', '--self-test']);
  run('node', ['scripts/check-architecture-ts.mjs']);

  if (!existsSync(join(root, 'web', 'node_modules'))) {
    run('npm', ['--prefix', 'web', 'ci']);
  }
  run('npm', ['run', 'build']);
  run('npm', ['--prefix', 'web', 'test']);
  run('npm', ['run', 'test:members']);

  const persistDir = mkdtempSync(join(tmpdir(), 'artifact-board-verify-'));
  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}`;
  let devLogs = '';
  let child = null;

  try {
    run(wranglerBin, [
      'd1', 'migrations', 'apply', 'DB',
      '--local', '-y', '--config', 'wrangler.jsonc', '--persist-to', persistDir,
    ], { ...process.env, CI: 'true', WRANGLER_HIDE_BANNER: 'true' });

    child = spawn(wranglerBin, [
      'dev', '--local', '--config', 'wrangler.jsonc',
      '--var', 'LOCAL_DEMO:true',
      '--ip', '127.0.0.1', '--port', String(port),
      '--persist-to', persistDir,
    ], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    });

    child.stdout.on('data', chunk => { devLogs += chunk.toString(); });
    child.stderr.on('data', chunk => { devLogs += chunk.toString(); });

    await waitForHealth(origin, child, () => devLogs);

    const testEnv = { ...process.env, ARTIFACT_URL: origin, ARTIFACT_TOKEN: 'local-demo-token' };
    run('npm', ['run', 'test:oauth'], testEnv);
    run('npm', ['run', 'test:e2e'], testEnv);
  } finally {
    if (child) await stopChild(child);
    rmSync(persistDir, { recursive: true, force: true });
  }

  runPluginChecks();
  console.log('verify: ALL CHECKS PASSED');
}

main().catch(err => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});
