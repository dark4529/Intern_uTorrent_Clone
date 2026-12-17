import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Free bytes on the disk that holds `path`. Node.js 16 has no call for this, so the system is asked. */
export async function freeSpace(path: string): Promise<number> {
  const full = resolve(path);
  if (process.platform === 'win32') {
    const script = `[IO.DriveInfo]::new('${full.slice(0, 2)}').AvailableFreeSpace`;
    return Number((await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true })).stdout);
  }
  const { stdout } = await run('df', ['-Pk', full]);
  return Number(stdout.trim().split('\n')[1].split(/\s+/)[3]) * 1024;
}

/** The last known value, refreshed in the background, for the status bar that asks every second. */
export class FreeSpaceMeter {
  private value = 0;
  private path = '';
  private nextAt = 0;

  read(path: string): number {
    const now = Date.now();
    if (path !== this.path || now >= this.nextAt) {
      this.path = path;
      this.nextAt = now + 15_000;
      freeSpace(path).then((v) => { this.value = v; }, () => undefined);
    }
    return this.value;
  }
}
