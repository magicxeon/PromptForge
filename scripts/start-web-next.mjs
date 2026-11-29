import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { homeIdentity, homeServer } from './web-next-home.mjs';
import { developmentAdminFixtureId } from '../server/config/authPolicy.js';
import { developmentApiEnvironment, developmentApiReady } from './authentication/development-startup.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const config = path.join(root, 'web-next', 'vite.config.ts');
const port = 6502;
const apiPort = 6500;
const apiLog = path.join(os.tmpdir(), `mpf-web-next-api-${createHash('sha256').update(root).digest('hex').slice(0, 12)}.log`);

// Probe the same IPv4 interface used by Vite; EADDRINUSE includes wildcard listeners.
function portAvailable(targetPort = port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', error => error.code === 'EADDRINUSE' ? resolve(false) : reject(error));
    probe.listen({ port: targetPort, host: '127.0.0.1', exclusive: true }, () => probe.close(() => resolve(true)));
  });
}

async function apiReady() {
  if (!await developmentApiReady()) return false;
  try {
    const response = await fetch(`http://127.0.0.1:${apiPort}/api/auth/config`, {
      signal: AbortSignal.timeout(1000), redirect: 'error'
    });
    if (!response.ok) return false;
    const config = await response.json();
    return config?.contractVersion === 1 && ['session', 'development_bypass'].includes(config.authMode);
  } catch { return false; }
}

async function ensureBackend() {
  if (await apiReady()) {
    console.log('Reusing existing API on port 6500.');
    return;
  }
  let apiChild;
  let spawnError;
  if (await portAvailable(apiPort)) {
    const envFile = path.join(root, '.env');
    const fileEnv = existsSync(envFile) ? dotenv.parse(readFileSync(envFile)) : {};
    const env = developmentApiEnvironment(process.env, fileEnv);
    if (Number(env.PORT ?? fileEnv.PORT ?? apiPort) !== apiPort) {
      throw new Error('The Image Playground expects API port 6500. Correct PORT in the existing backend configuration.');
    }
    console.log(`Starting existing API on port 6500. Startup log: ${apiLog}`);
    const log = openSync(apiLog, 'a');
    try {
      // Keep the shared API alive when the frontend terminal closes.
      apiChild = spawn(process.execPath, [path.join(root, 'scripts', 'start-web-next-api.mjs')], {
        cwd: root, env, detached: true, windowsHide: true, stdio: ['ignore', log, log]
      });
      apiChild.once('error', error => { spawnError = error; });
    } finally { closeSync(log); }
  } else {
    console.log('Waiting for the existing service on port 6500 to become ready...');
  }
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (spawnError || apiChild && apiChild.exitCode !== null) break;
    if (await apiReady()) {
      apiChild?.unref();
      console.log('API ready: /api/health and /api/auth/config responded successfully.');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  // Only clean up the unsuccessful process created by this invocation; never kill another API.
  if (apiChild?.pid && apiChild.exitCode === null) apiChild.kill('SIGTERM');
  throw new Error(`API on port 6500 is not ready; frontend was not started. ${apiChild ? `Inspect ${apiLog}.` : 'Inspect the existing backend terminal.'}`);
}

async function clearPreviousListener(targetPort) {
  if (await portAvailable(targetPort)) return;
  if (process.platform !== 'win32') {
    throw new Error(`Port ${targetPort} is busy. Close the existing service terminal before starting again.`);
  }
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(root, 'scripts', 'stop-web-next-port.ps1'), '-Port', String(targetPort)
  ], {
    windowsHide: true,
    stdio: 'inherit',
    env: { ...process.env, MPF_WEB_NEXT_NODE: process.execPath, MPF_WEB_NEXT_VITE: vite, MPF_WEB_NEXT_CONFIG: config,
      MPF_WEB_NEXT_API: path.join(root, 'scripts', 'start-web-next-api.mjs') }
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Port ${targetPort} cleanup was refused or failed. No new frontend was started.`);
  const deadline = Date.now() + 10_000;
  while (!await portAvailable(targetPort)) {
    if (Date.now() >= deadline) throw new Error(`Port ${targetPort} is still busy after stopping the previous service.`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

try {
  if (process.argv.slice(2).some(arg => !['--stop','--restart-api','--home'].includes(arg))) {
    throw new Error('Usage: node scripts/start-web-next.mjs [--stop | --restart-api] [--home]');
  }
  if (!process.argv.includes('--stop') && (!existsSync(vite) || !existsSync(config))) {
    throw new Error('Frontend dependencies/config are missing. Run npm.cmd install from the repository root.');
  }
  if (process.argv.includes('--stop')) {
    await clearPreviousListener(port);
    console.log(`Port ${port} is clear. API port 6500 was not touched.`);
  } else {
    let mobile;
    const homeHost = '192.168.1.200';
    if (process.argv.includes('--home')) {
      if (!Object.values(os.networkInterfaces()).flat().some(entry => entry?.address === homeHost)) throw new Error('Home interface ' + homeHost + ' is unavailable.');
      const settings = { ...dotenv.parse(readFileSync(path.join(root, '.env'))), ...process.env };
      if ((settings.NODE_ENV || 'development') !== 'development' || settings.AUTH_DEV_BYPASS_ENABLED !== 'true' ||
          (settings.AUTH_DEV_BYPASS_ROLE || settings.UTH_DEV_BYPASS_ROLE) !== 'admin') throw new Error('Home mode requires the local development admin fixture.');
      const build = spawnSync(process.execPath, [vite, 'build', '--config', config], { cwd: path.join(root, 'web-next'), stdio: 'inherit' });
      if (build.status !== 0) throw new Error('Mobile frontend build failed.');
      const identity = homeIdentity(path.join(process.env.LOCALAPPDATA || os.homedir(), 'ModelPromptForge', 'home-pairing'), homeHost);
      mobile = homeServer(identity, homeHost + ':' + port, path.join(root, 'web-next', 'dist'));
    }
    await clearPreviousListener(port);
    if (process.argv.includes('--restart-api')) {
      await clearPreviousListener(apiPort);
      if (process.platform === 'win32') {
        const backup = spawnSync('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
          '-File', path.join(root, 'scripts', 'backup-server-data.ps1')
        ], { cwd: root, stdio: 'inherit', windowsHide: true });
        if (backup.error) throw backup.error;
        if (backup.status !== 0) throw new Error('Server data backup failed. Startup stopped.');
      }
    }
    await ensureBackend();
    if (mobile) {
      const response = await fetch('http://127.0.0.1:' + apiPort + '/api/me', { redirect: 'error', signal: AbortSignal.timeout(3000) });
      const actor = response.ok && await response.json();
      if (actor?.authMode !== 'development_bypass' || actor.role !== 'admin' || actor.userId !== developmentAdminFixtureId)
        throw new Error('The running API did not confirm the development admin fixture.');
      await new Promise((resolve, reject) => {
        mobile.once('error', reject);
        mobile.listen(port, homeHost, resolve);
      });
      console.log('Paired phone: https://' + homeHost + ':' + port);
    }
    console.log(`Starting Web Next at http://localhost:${port}.`);
    // Explicit absolute markers let the next invocation identify this exact workspace's listener.
    const envFile = path.join(root, '.env');
    const proxySecret = process.env.WEB_NEXT_PROXY_SECRET ??
      (existsSync(envFile) ? dotenv.parse(readFileSync(envFile)).WEB_NEXT_PROXY_SECRET : undefined);
    const child = spawn(process.execPath, [vite, '--config', config, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd: path.join(root, 'web-next'), stdio: 'inherit', windowsHide: true,
      env: { ...process.env, ...(proxySecret ? { WEB_NEXT_PROXY_SECRET: proxySecret } : {}) }
    });
    const stop = () => { if (child.exitCode === null) child.kill('SIGTERM'); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.once('exit', stop);
    child.once('error', error => { mobile?.close(); console.error(error.message); process.exitCode = 1; });
    child.once('exit', code => { mobile?.close(); mobile?.closeAllConnections(); process.exitCode = code ?? 0; });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
