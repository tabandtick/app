// Headless Chrome for the tests, in a profile of its own. Chrome and its profile go
// however the test ends: passing, failing, crashing, or stopped (Ctrl-C, or killed by
// a time limit). Only kill -9 of the test itself can leave them behind.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Starts Chrome, and gives the port to reach it on
export async function startChrome(name) {
  const path = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  if (!path) { console.error('Chrome not found: set CHROME to its path'); process.exit(2); }
  const dir = mkdtempSync(join(tmpdir(), 'tabandtick-' + name + '-'));
  const chrome = spawn(path, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir,
    '--no-first-run', '--no-sandbox', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
  process.on('exit', () => {
    chrome.kill('SIGKILL'); // at once, so it can't write to its profile as that goes
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1)); // which runs the above

  for (let i = 0; i < 300; i++) { // up to a minute: Chrome can start slowly on GitHub
    try {
      const port = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      await fetch('http://127.0.0.1:' + port + '/json/version');
      return port;
    } catch { await new Promise(r => setTimeout(r, 200)); }
  }
  console.error('Chrome didn’t start');
  process.exit(2);
}
