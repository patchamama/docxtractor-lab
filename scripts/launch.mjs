// Cross-platform launcher: installs missing packages, starts the server and opens the browser.
// start.bat and start.sh only make sure a suitable Node.js exists and then run this file.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Written only after a successful install, so an interrupted one is repeated.
const marker = (dir) => path.join(dir, 'node_modules', '.lab-installed');

export function markInstalled(dir) {
  fs.writeFileSync(marker(dir), '');
}

export function needsInstall(dir) {
  if (!fs.existsSync(marker(dir))) return true;
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  return Object.entries(dependencies).some(([name, wanted]) => {
    try {
      const installed = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', name, 'package.json'), 'utf8'));
      return installed.version !== wanted;
    } catch {
      return true;
    }
  });
}

// LAB_PAGE chooses the page to open (start_finereader opens finereader.html). It is written without the leading
// slash because Git Bash on Windows rewrites a value like /x into a Windows path. Only a plain path of the lab is
// accepted: nothing that could lead to another site, a query or a folder above the lab.
export function pageUrl(base, page) {
  const safe = typeof page === 'string' && /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(page) && !page.split('/').includes('..');
  return safe ? `${base}/${page}` : base;
}

export function browserCommand(platform, url) {
  if (platform === 'win32') return ['cmd', ['/c', 'start', '', url]];
  return [platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}

function install() {
  fs.rmSync(marker(root), { force: true });
  const nodeDir = path.dirname(process.execPath);
  const npmCli = [
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].find((file) => fs.existsSync(file));
  // The cache stays in the project folder so a portable copy leaves nothing behind.
  const args = ['ci', '--omit=dev', '--no-audit', '--no-fund', '--cache', path.join(root, '.tools', 'npm-cache')];
  const result = npmCli
    ? spawnSync(process.execPath, [npmCli, ...args], { cwd: root, stdio: 'inherit' })
    : spawnSync('npm', args.map((arg) => `"${arg}"`), { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error('npm install failed; check the messages above and your internet connection.');
  markInstalled(root);
}

async function labIsUp(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return (await response.text()).includes('<title>DocXtractor Lab</title>');
  } catch {
    return false;
  }
}

function openBrowser(url) {
  console.log(`Opening ${url}`);
  if (process.env.LAB_NO_BROWSER) return;
  const [command, args] = browserCommand(process.platform, url);
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(`Could not open a browser. Open ${url} manually.`));
  child.unref();
}

async function main() {
  const envFile = path.join(root, '.env');
  const hasEnv = fs.existsSync(envFile);
  if (hasEnv) process.loadEnvFile(envFile);
  const { readConfig } = await import('../lib/config.mjs');
  const url = `http://127.0.0.1:${readConfig().port}`;

  if (await labIsUp(url)) {
    console.log(`DocXtractor Lab is already running: ${url}`);
    openBrowser(pageUrl(url, process.env.LAB_PAGE));
    return;
  }
  if (needsInstall(root)) {
    console.log('Installing the missing packages into this folder...');
    install();
  }
  if (!hasEnv) console.log('No .env file found: starting with the default settings (see "Configuration reference" in README.md).');

  const server = spawn(process.execPath, ['server.mjs'], { cwd: root, stdio: 'inherit' });
  let exited = false;
  server.on('exit', (code) => { exited = true; process.exitCode = code ?? 0; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));

  for (let attempt = 0; attempt < 60 && !exited; attempt += 1) {
    if (await labIsUp(url)) {
      openBrowser(pageUrl(url, process.env.LAB_PAGE));
      console.log('Press Ctrl+C to stop the server.');
      return;
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  if (!exited) console.log(`The server did not answer yet. Open ${url} manually.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
