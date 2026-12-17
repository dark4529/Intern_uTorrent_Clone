import { Component, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { ApiService } from '../api.service';
import { Torrent, TorrentDetails, TorrentFile } from '../models';
import { StoreService } from '../store.service';

/** Shown for a held torrent. For a magnet link the file list appears once a peer has sent the metadata. */
@Component({
  selector: 'app-add-dialog',
  template: `
    <app-window title="Add New Torrent" [width]="760" (closed)="cancel()">
      <div class="cols">
        <div class="side">
          <fieldset>
            <legend>Save In</legend>
            <div class="path"><input type="text" aria-label="Save In" [(ngModel)]="path"><button class="btn small" aria-label="Choose folder" (click)="picking = true">...</button></div>
          </fieldset>
          <fieldset>
            <legend>Torrent Options</legend>
            <label><input type="checkbox" [(ngModel)]="start">Start torrent</label>
            <label><input type="checkbox" [(ngModel)]="sequential">Download in sequential order</label>
          </fieldset>
          <fieldset>
            <legend>Information</legend>
            <dl>
              <dt>Name:</dt><dd>{{ torrent?.name }}</dd>
              <ng-container *ngIf="details?.comment"><dt>Comment:</dt><dd>{{ details?.comment }}</dd></ng-container>
              <dt>Size:</dt><dd><span *ngIf="details">{{ chosenSize | bytes }} (disk space: {{ store.stats?.disk_free | bytes }})</span></dd>
              <ng-container *ngIf="chosenUnpacked"><dt>Unpacked:</dt><dd>{{ chosenUnpacked | bytes }}</dd></ng-container>
              <ng-container *ngIf="date"><dt>Date:</dt><dd>{{ date }}</dd></ng-container>
            </dl>
          </fieldset>
        </div>
        <fieldset class="contents">
          <legend>Torrent Contents</legend>
          <div class="pick">
            <button class="btn" [disabled]="!files" (click)="all(true)">Select All</button>
            <button class="btn" [disabled]="!files" (click)="all(false)">Select None</button>
            <span *ngIf="files as f" class="soft">{{ chosen.size }} of {{ f.length }} files</span>
          </div>
          <div class="list">
            <table *ngIf="files as list; else waiting" class="grid">
              <thead><tr><th>Name</th><th class="num" style="width: 76px">Size</th><th class="num" style="width: 80px">Unpacked</th></tr></thead>
              <tbody>
                <tr *ngFor="let f of list">
                  <td [title]="f.path"><label><input type="checkbox" [checked]="chosen.has(f.index)" (change)="toggle(f.index)">{{ shortPath(f.path) }}</label></td>
                  <td class="num">{{ f.size | bytes }}</td><td class="num">{{ f.original_size | bytes }}</td>
                </tr>
              </tbody>
            </table>
            <ng-template #waiting><div class="empty">{{ torrent?.error || 'Downloading metadata from peers...' }}<br>{{ peersText() }}</div></ng-template>
          </div>
        </fieldset>
      </div>
      <p *ngIf="error" class="error">{{ error }}</p>
      <div class="buttons">
        <button class="btn default" [disabled]="!files || chosen.size === 0 || busy" (click)="ok()">OK</button>
        <button class="btn" [disabled]="busy" (click)="cancel()">Cancel</button>
      </div>
    </app-window>
    <app-folder-picker *ngIf="picking" [start]="path" (picked)="path = $event; picking = false" (closed)="picking = false"></app-folder-picker>`,
  styles: [`
    .cols { display: grid; grid-template-columns: 290px minmax(0, 1fr); gap: 10px; }
    .side { display: flex; flex-direction: column; gap: 8px; }
    .side label { display: block; margin-top: 4px; }
    .path { display: flex; gap: 4px; } .path input { flex: 1; min-width: 0; }
    .btn.small { min-width: 28px; padding: 0; }
    dl { display: grid; grid-template-columns: 62px minmax(0, 1fr); gap: 3px 4px; margin: 0; } dd { margin: 0; overflow-wrap: anywhere; }
    .contents { display: flex; flex-direction: column; }
    .pick { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
    .list { height: 290px; background: var(--surface); border: 1px solid #9a9a9a; overflow: auto; }
    p { margin: 8px 0 0; }
    .buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  `],
})
export class AddDialogComponent implements OnDestroy {
  details?: TorrentDetails;
  files?: TorrentFile[];
  chosen: ReadonlySet<number> = new Set();
  path = '';
  start = true;
  sequential = false;
  picking = false;
  busy = false;
  error = '';
  private readonly hash: string;
  private readonly subscription: Subscription;
  private loading = false;

  constructor(readonly store: StoreService, private readonly api: ApiService) {
    this.hash = (store.dialog as { hash: string }).hash;
    void store.attempt(async () => { this.path = (await api.details(this.hash)).save_path; });
    this.subscription = store.updated.subscribe(() => this.load());
    this.load();
  }
  ngOnDestroy(): void { this.subscription.unsubscribe(); }

  /** The files can be listed as soon as the metadata is known. */
  private load(): void {
    if (this.files || this.loading || this.torrent?.state !== 'AWAITING_SELECTION') return;
    this.loading = true;
    void this.store.attempt(async () => {
      const [details, files] = await Promise.all([this.api.details(this.hash), this.api.files(this.hash)]);
      this.details = details;
      this.files = files;
      this.chosen = new Set(files.filter((f) => f.priority > 0).map((f) => f.index));
    }).then(() => { this.loading = false; });
  }

  get torrent(): Torrent | undefined { return this.store.torrents.find((t) => t.info_hash === this.hash); }
  get chosenSize(): number { return this.sum((f) => f.size); }
  get chosenUnpacked(): number { return this.files?.some((f) => f.original_size !== null) ? this.sum((f) => f.original_size ?? f.size) : 0; }
  get date(): string { return this.details?.creation_date ? new Date(this.details.creation_date).toLocaleString() : ''; }
  private sum(f: (x: TorrentFile) => number): number {
    return (this.files ?? []).filter((x) => this.chosen.has(x.index)).reduce((n, x) => n + f(x), 0);
  }
  shortPath(p: string): string { return (this.files?.length ?? 0) > 1 ? p.slice(p.indexOf('/') + 1) : p; }
  peersText(): string {
    const t = this.torrent;
    return t ? `${t.seeds_connected + t.peers_connected} connected, ${t.seeds_swarm + t.peers_swarm} known to the tracker` : '';
  }
  all(on: boolean): void { this.chosen = new Set(on ? this.files!.map((f) => f.index) : []); }
  toggle(i: number): void {
    const n = new Set(this.chosen);
    if (!n.delete(i)) n.add(i);
    this.chosen = n;
  }

  async ok(): Promise<void> {
    this.busy = true;
    try {
      const skipped = this.files!.filter((f) => !this.chosen.has(f.index)).map((f) => f.index);
      await this.api.update(this.hash, { save_path: this.path, sequential: this.sequential });
      await this.api.prioritise(this.hash, Array.from(this.chosen), 2);
      await this.api.prioritise(this.hash, skipped, 0);
      await this.api.update(this.hash, { action: 'start' });
      if (!this.start) await this.api.update(this.hash, { action: 'stop' });
      this.store.selection = new Set([this.hash]);
      this.store.dialog = undefined;
    } catch (e) { this.error = (e as Error).message; this.busy = false; }
  }

  /** Cancelling withdraws the torrent; nothing has been downloaded yet. */
  cancel(): void {
    if (this.picking || this.busy) return;
    this.store.dialog = undefined;
    void this.store.attempt(() => this.api.remove(this.hash, false));
  }
}
