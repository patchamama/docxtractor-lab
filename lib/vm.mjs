// Client for the persistent PowerShell bridge (ps/bridge.ps1).
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const BRIDGE = fileURLToPath(new URL('../ps/bridge.ps1', import.meta.url));

// Escaping non-ASCII keeps the request independent of the console code page.
export function asciiJson(value) {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function createBridge({ vmUser, vmPassword }, spawnImpl = spawn) {
  let child = null;
  let nextId = 0;
  const pending = new Map();

  function start() {
    if (child) return child;
    child = spawnImpl('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', BRIDGE], {
      env: { ...process.env, VM_USER: vmUser ?? '', VM_PASSWORD: vmPassword ?? '' },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.startsWith('@@')) return;
      const message = JSON.parse(line.slice(2));
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (!message.ok) return waiter.reject(new Error(message.error));
      try {
        waiter.resolve(JSON.parse(message.json));
      } catch {
        waiter.reject(new Error(`The action returned invalid JSON: ${String(message.json).slice(0, 200)}`));
      }
    });
    // Without PowerShell (macOS, Linux) the process cannot start: answer the waiting requests instead of crashing.
    child.on('error', () => {
      child = null;
      for (const waiter of pending.values()) waiter.reject(new Error('PowerShell is not available on this system, so Hyper-V and Windows machines cannot be reached from here'));
      pending.clear();
    });
    child.stdin.on('error', () => {});
    child.on('exit', () => {
      child = null;
      for (const waiter of pending.values()) waiter.reject(new Error('The PowerShell bridge stopped'));
      pending.clear();
    });
    return child;
  }

  return {
    // Requests are processed one at a time by the bridge, so timeouts include queueing time.
    // A credential travels over the pipe with the request, never on a command line.
    run(action, args = {}, target = { type: 'local' }, timeoutMs = 600_000, credential = undefined) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Action "${action}" timed out. If it had already started, its outcome is unknown: check before retrying.`));
        }, timeoutMs);
        pending.set(id, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        start().stdin.write(`${asciiJson({ id, action, args, target, credential, deadline: Date.now() + timeoutMs })}\n`);
      });
    },
    stop() { child?.stdin.end(); },
  };
}
