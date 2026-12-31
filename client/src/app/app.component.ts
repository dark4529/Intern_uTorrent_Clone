import { Component, ElementRef, HostListener, ViewChild } from '@angular/core';
import { ApiService } from './api.service';
import { readDroppedFiles } from './dropped-files';
import { Job } from './models';
import { FILTERS, Menu, MenuItem, StoreService } from './store.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
})
export class AppComponent {
  sidebarWidth = 168;
  detailsHeight = 250;
  readonly initialMagnet: string;
  anonymousEnabled = false;
  visibleIp = '';

  playerOnlyMode = false;
  playerStreamUrl = '';
  playerTitle = 'Connecting to swarm & fetching metadata...';
  playerHash = '';

  @ViewChild('picker', { static: true }) private readonly picker!: ElementRef<HTMLInputElement>;

  readonly filters: { id: string; title: string; icon: string; color?: string }[] = [
    { id: 'all', title: 'Torrents', icon: 'list' },
    { id: 'downloading', title: 'Downloading', icon: 'down', color: 'var(--blue)' },
    { id: 'seeding', title: 'Seeding', icon: 'up', color: 'var(--green)' },
    { id: 'completed', title: 'Completed', icon: 'check', color: 'var(--green)' },
    { id: 'active', title: 'Active', icon: 'active' },
    { id: 'inactive', title: 'Inactive', icon: 'inactive' },
  ];

  constructor(readonly store: StoreService, private readonly api: ApiService) {
    const url = new URL(location.href);
    this.initialMagnet = url.searchParams.get('magnet') ?? '';
    if (this.initialMagnet) {
      this.playerOnlyMode = true;
      url.searchParams.delete('magnet');
      history.replaceState(null, '', url.href);
      void this.startVideoOnlyStream(this.initialMagnet);
    }
    void this.refreshAnonymous();
  }

  async startVideoOnlyStream(magnetUri: string): Promise<void> {
    await this.store.attempt(async () => {
      const added = await this.api.add({ uri: magnetUri.trim(), hold: false, sequential: true });
      this.playerHash = added.info_hash;
      this.store.selection = new Set([added.info_hash]);

      for (let i = 0; i < 60; i++) {
        const files = await this.api.files(added.info_hash);
        if (files.length > 0) {
          const video = files.find((f) => /\.(mp4|webm|mkv|mov)$/i.test(f.path)) ?? files[0];
          const skipIndices = files.filter((f) => f.index !== video.index).map((f) => f.index);
          if (skipIndices.length > 0) {
            await this.api.prioritise(added.info_hash, skipIndices, 0);
          }
          await this.api.prioritise(added.info_hash, [video.index], 3);
          this.playerTitle = video.path;
          this.playerStreamUrl = this.api.streamUrl(added.info_hash, video.index);
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      this.playerTitle = 'Timed out waiting for peer metadata.';
    });
  }

  exitPlayerOnly(): void {
    this.playerOnlyMode = false;
    this.playerStreamUrl = '';
  }

  registerMagnetHandler(): void {
    try {
      navigator.registerProtocolHandler('magnet', `${location.origin}/?magnet=%s`, 'uTorrent Clone');
      alert('Click the protocol icon (◊) in Chrome’s address bar and choose "Allow" so pasting any magnet: link opens the video player directly.');
    } catch (e) {
      alert(`Could not register protocol handler: ${(e as Error).message}`);
    }
  }

  async refreshAnonymous(): Promise<void> {
    const res = await this.api.anonymousStatus().catch(() => undefined);
    if (res) {
      this.anonymousEnabled = res.enabled;
      this.visibleIp = res.visible_ip;
    }
  }

  async toggleAnonymous(): Promise<void> {
    await this.api.setAnonymous(!this.anonymousEnabled);
    await this.refreshAnonymous();
    alert(`Anonymous Mode (Tor SOCKS5): ${this.anonymousEnabled ? 'ON' : 'OFF'}\nVisible IP: ${this.visibleIp}`);
  }

  async copySelectedMagnet(): Promise<void> {
    const hash = Array.from(this.store.selection)[0];
    if (!hash) return;
    const res = await this.api.magnetUrl(hash);
    await navigator.clipboard.writeText(res.magnet_uri);
    alert(`Copied Magnet URI:\n${res.magnet_uri}`);
  }

  get runningJob(): Job | undefined { return this.store.jobs.find((j) => j.status === 'running'); }
  count(filter: string): number { return this.store.torrents.filter(FILTERS[filter]).length; }
  labelCount(l: string): number { return this.store.torrents.filter((t) => t.label === l).length; }

  openFile(): void { this.picker.nativeElement.click(); }
  picked(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.files?.[0]) void this.store.addTorrentFile(input.files[0]);
    input.value = '';
  }

  @HostListener('document:keydown.escape')
  closeMenu(): void { this.store.menu = undefined; }
  choose(i: MenuItem): void { this.closeMenu(); i.action?.(); }

  @HostListener('dragover', ['$event'])
  allowDrop(e: DragEvent): void { e.preventDefault(); }

  @HostListener('drop', ['$event'])
  async drop(e: DragEvent): Promise<void> {
    e.preventDefault();
    if (!e.dataTransfer || this.store.dialog) return;
    const { name, files } = await readDroppedFiles(e.dataTransfer);
    if (files.length === 1 && files[0].path.toLowerCase().endsWith('.torrent')) return this.store.addTorrentFile(files[0].file);
    if (files.length > 0) this.store.dialog = { kind: 'create', files, name };
  }

  menuBar(e: MouseEvent, items: Menu): void {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.store.menu = { items, x: box.left, y: box.bottom };
  }

  fileMenu(): Menu {
    const s = this.store;
    return [
      { label: 'Add Torrent...', action: () => this.openFile() },
      { label: 'Add Torrent from URL...', action: () => { s.dialog = { kind: 'add-url' }; } },
      null,
      { label: 'Create New Torrent...', action: () => { s.dialog = { kind: 'create' }; } },
    ];
  }

  optionsMenu(): Menu {
    const all = this.store.torrents.map((t) => t.info_hash);
    const hasSelection = this.store.selection.size === 1;
    return [
      { label: 'Preferences...', action: () => { this.store.dialog = { kind: 'preferences' }; } },
      { label: 'Copy Magnet URI for Selected Torrent', disabled: !hasSelection, action: () => void this.copySelectedMagnet() },
      { label: 'Open Magnet Links with This Client', action: () => this.registerMagnetHandler() },
      { label: `Anonymous Mode (Tor SOCKS5)${this.visibleIp ? ' — ' + this.visibleIp : ''}`, checked: this.anonymousEnabled, action: () => void this.toggleAnonymous() },
      null,
      { label: 'Start All Torrents', disabled: !all.length, action: () => this.store.act('start', all) },
      { label: 'Pause All Torrents', disabled: !all.length, action: () => this.store.act('pause', all) },
      { label: 'Stop All Torrents', disabled: !all.length, action: () => this.store.act('stop', all) },
    ];
  }

  helpMenu(): Menu { return [{ label: 'About', action: () => { this.store.dialog = { kind: 'about' }; } }]; }

  remove(): void { this.store.dialog = { kind: 'remove', hashes: Array.from(this.store.selection) }; }

  drag(e: PointerEvent, what: 'sidebar' | 'details'): void {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => {
      if (what === 'sidebar') this.sidebarWidth = Math.min(400, Math.max(100, m.clientX));
      else this.detailsHeight = Math.min(innerHeight - 200, Math.max(80, innerHeight - 23 - m.clientY));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true });
  }

  menuLeft(x: number): number { return Math.min(x, innerWidth - 250); }
  menuTop(y: number, items: Menu): number { return Math.max(0, Math.min(y, innerHeight - 8 - items.reduce((h, i) => h + (i ? 22 : 7), 4))); }
}