import { Injectable, NgZone } from '@angular/core';
import { Subject } from 'rxjs';
import { ApiService, BASE } from './api.service';
import { Job, Snapshot, Stats, Torrent } from './models';

/** 'all', 'downloading', 'seeding', 'completed', 'active', 'inactive' or 'label:<name>'. */
export type Filter = string;

export type Dialog =
  | { kind: 'add-url' }
  | { kind: 'add'; hash: string }
  | { kind: 'create'; files?: { path: string; file: File }[]; name?: string }
  | { kind: 'remove'; hashes: string[] }
  | { kind: 'limits'; hashes: string[] }
  | { kind: 'label'; hashes: string[] }
  | { kind: 'preferences' }
  | { kind: 'about' };

export interface MenuItem { label: string; action?: () => void; disabled?: boolean; checked?: boolean; bold?: boolean }
/** null draws a separator. */
export type Menu = (MenuItem | null)[];

const isActive = (t: Torrent): boolean => t.dl_speed_bps + t.ul_speed_bps > 0;
const isComplete = (t: Torrent): boolean => t.size > 0 && t.completed >= t.size;

export const FILTERS: Record<string, (t: Torrent) => boolean> = {
  all: () => true,
  downloading: (t) => !isComplete(t),
  seeding: (t) => t.state === 'SEEDING',
  completed: isComplete,
  active: isActive,
  inactive: (t) => !isActive(t),
};

/** Shared state: the live snapshot from the server plus selection, filter and open dialog. */
@Injectable({ providedIn: 'root' })
export class StoreService {
  connected = false;
  node = '';
  torrents: Torrent[] = [];
  jobs: Job[] = [];
  stats?: Stats;
  /** Emits after every snapshot, about once a second. */
  readonly updated = new Subject<void>();

  filter: Filter = 'all';
  search = '';
  selection: ReadonlySet<string> = new Set();
  dialog?: Dialog;
  menu?: { items: Menu; x: number; y: number };
  notice?: string;

  constructor(private readonly api: ApiService, private readonly zone: NgZone) { this.connect(); }

  get visible(): Torrent[] {
    const words = this.search.toLowerCase().split(/\s+/).filter(Boolean);
    const test = this.filter.startsWith('label:') ? (t: Torrent) => t.label === this.filter.slice(6) : FILTERS[this.filter];
    return this.torrents.filter((t) => test(t) && words.every((w) => t.name.toLowerCase().includes(w)));
  }
  get labels(): string[] { return Array.from(new Set(this.torrents.map((t) => t.label).filter(Boolean))).sort(); }
  get selected(): Torrent[] { return this.torrents.filter((t) => this.selection.has(t.info_hash)); }
  /** The torrent shown in the lower pane. */
  get current(): Torrent | undefined { return this.selected[0]; }

  private connect(): void {
    const stream = new EventSource(`${BASE}/stream`);
    // zone.js does not watch EventSource, so Angular has to be told that something changed.
    stream.onmessage = (m: MessageEvent<string>) => this.zone.run(() => {
      const s = JSON.parse(m.data) as Snapshot;
      this.connected = true;
      this.node = s.node;
      this.torrents = s.torrents;
      this.jobs = s.jobs;
      this.stats = s.stats;
      this.updated.next();
    });
    stream.onerror = () => this.zone.run(() => {
      this.connected = false;
      // EventSource reconnects by itself after a lost connection, but gives up after an error response.
      if (stream.readyState === EventSource.CLOSED) setTimeout(() => this.connect(), 5000);
    });
  }

  /** Runs an API call and shows its error, if any, in a message box. */
  async attempt(work: () => Promise<unknown>): Promise<void> {
    try { await work(); } catch (e) { this.notice = (e as Error).message; }
  }

  act(action: string, hashes = Array.from(this.selection)): void {
    void this.attempt(() => Promise.all(hashes.map((h) => this.api.update(h, { action }))));
  }

  async addTorrentFile(file: File): Promise<void> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
    await this.attempt(async () => {
      const { info_hash } = await this.api.add({ torrent: btoa(text), hold: true, sequential: false });
      this.dialog = { kind: 'add', hash: info_hash };
    });
  }

  openMenu(e: MouseEvent, items: Menu): void {
    e.preventDefault();
    e.stopPropagation();
    this.menu = { items, x: e.clientX, y: e.clientY };
  }

  async copy(text: string): Promise<void> {
    await navigator.clipboard.writeText(text).catch(() => { this.notice = 'The browser did not allow access to the clipboard'; });
  }
}
