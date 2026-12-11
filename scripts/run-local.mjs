import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

const isProd = process.argv.includes('--prod');

function ensureDependencies() {
  const missing = [];
  if (!fs.existsSync(path.join(BACKEND_DIR, 'node_modules'))) missing.push('backend');
  if (!fs.existsSync(path.join(FRONTEND_DIR, 'node_modules'))) missing.push('frontend');
  if (missing.length > 0) {
    console.error(
      `Missing node_modules in: ${missing.join(', ')}.\nRun "npm run install:all" first.`,
    );
    process.exit(1);
  }
}

function pipePrefixed(stream, prefix, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`[${prefix}] ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`[${prefix}] ${buffer}\n`);
    }
  });
}

function runProdMode() {
  const distIndex = path.join(FRONTEND_DIR, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    console.info('Building frontend bundle for local production mode...');
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const build = spawnSync(npmCmd, ['run', 'build'], {
      cwd: FRONTEND_DIR,
      stdio: 'inherit',
    });
    if (build.status !== 0) {
      process.exit(build.status ?? 1);
    }
  }

  const port = process.env.PORT || 8000;
  console.info(`Starting E-QR & OTP Authentication at http://localhost:${port} ...`);
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: BACKEND_DIR,
    stdio: 'inherit',
  });

  const stop = (signal) => {
    if (!child.killed) child.kill(signal);
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  child.on('exit', (code) => process.exit(code ?? 0));
}

function runDevMode() {
  console.info('Starting E-QR & OTP Authentication (local dev mode)...');
  console.info('  Frontend: http://localhost:5173');
  console.info('  Backend:  http://localhost:8000\n');

  const backend = spawn(process.execPath, ['--watch', 'src/server.js'], {
    cwd: BACKEND_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: FRONTEND_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  pipePrefixed(backend.stdout, 'backend', process.stdout);
  pipePrefixed(backend.stderr, 'backend', process.stderr);
  pipePrefixed(frontend.stdout, 'frontend', process.stdout);
  pipePrefixed(frontend.stderr, 'frontend', process.stderr);

  let shuttingDown = false;
  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const proc of [backend, frontend]) {
      if (proc.exitCode === null && !proc.killed) {
        proc.kill('SIGTERM');
      }
    }
    setTimeout(() => process.exit(code), 250).unref();
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  backend.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[backend] exited with code ${code ?? 0}`);
      shutdown(code ?? 1);
    }
  });
  frontend.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[frontend] exited with code ${code ?? 0}`);
      shutdown(code ?? 1);
    }
  });
}

ensureDependencies();
if (isProd) {
  runProdMode();
} else {
  runDevMode();
}
