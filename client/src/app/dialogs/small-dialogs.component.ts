import { Component, Input, OnInit } from '@angular/core';
import { ApiService } from '../api.service';
import { Torrent } from '../models';
import { StoreService } from '../store.service';

const STYLES = `
  p { margin: 0 0 10px; overflow-wrap: anywhere; }
  p.error { margin: 8px 0 0; }
  .row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .row label { flex: 0 0 150px; } .row input { flex: 1; min-width: 0; }
  .buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  input[type=text], textarea { width: 100%; }
`;

@Component({
  selector: 'app-add-url-dialog',
  template: `
    <app-window title="Add Torrent from URL" [width]="500" (closed)="store.dialog = undefined">
      <form (ngSubmit)="add()">
        <p><label for="uri">Enter the magnet link of the torrent you want to add:</label></p>
        <textarea id="uri" name="uri" rows="4" [(ngModel)]="uri" (keydown.enter)="$event.preventDefault(); add()"></textarea>
        <p *ngIf="error" class="error">{{ error }}</p>
        <div class="buttons"><button class="btn default" [disabled]="busy || !uri.trim()">OK</button><button class="btn" type="button" (click)="store.dialog = undefined">Cancel</button></div>
      </form>
    </app-window>`,
  styles: [STYLES],
})
export class AddUrlDialogComponent implements OnInit {
  @Input() initial = '';
  uri = '';
  error = '';
  busy = false;

  constructor(readonly store: StoreService, private readonly api: ApiService) {}
  ngOnInit(): void { this.uri = this.initial; }

  async add(): Promise<void> {
    if (!this.uri.trim() || this.busy) return;
    this.busy = true;
    try {
      // Held until the user has chosen the files in the next dialog.
      const { info_hash } = await this.api.add({ uri: this.uri.trim(), hold: true, sequential: false });
      this.store.dialog = { kind: 'add', hash: info_hash };
    } catch (e) { this.error = (e as Error).message; this.busy = false; }
  }
}

@Component({
  selector: 'app-remove-dialog',
  template: `
    <app-window title="Remove Torrent" (closed)="store.dialog = undefined">
      <p>{{ question }}</p>
      <label><input type="checkbox" [(ngModel)]="data">Also delete the downloaded files</label>
      <p *ngIf="data && original" class="error">This torrent shares files that were not copied. Your original files in their own folder will be deleted.</p>
      <div class="buttons"><button class="btn default" (click)="remove()">Remove</button><button class="btn" (click)="store.dialog = undefined">Cancel</button></div>
    </app-window>`,
  styles: [STYLES],
})
export class RemoveDialogComponent {
  data = false;
  private readonly hashes: string[];

  constructor(readonly store: StoreService, private readonly api: ApiService) {
    this.hashes = store.dialog?.kind === 'remove' ? store.dialog.hashes : [];
  }
  private get targets(): Torrent[] { return this.store.torrents.filter((t) => this.hashes.includes(t.info_hash)); }
  get question(): string { return this.targets.length === 1 ? `Remove "${this.targets[0].name}" from the list?` : `Remove ${this.targets.length} torrents from the list?`; }
  /** Created without compression: the torrent may point at the user's own files. */
  get original(): boolean { return this.targets.some((t) => t.created_here && t.original_size === null); }

  remove(): void {
    const hashes = this.targets.map((t) => t.info_hash), data = this.data;
    this.store.dialog = undefined;
    this.store.selection = new Set();
    void this.store.attempt(() => Promise.all(hashes.map((h) => this.api.remove(h, data))));
  }
}

@Component({
  selector: 'app-limits-dialog',
  template: `
    <app-window title="Speed Limits" [width]="330" (closed)="store.dialog = undefined">
      <form (ngSubmit)="save()">
        <div class="row"><label for="dl">Download limit (kB/s):</label><input id="dl" name="dl" type="number" min="0" step="1" [(ngModel)]="down"></div>
        <div class="row"><label for="ul">Upload limit (kB/s):</label><input id="ul" name="ul" type="number" min="0" step="1" [(ngModel)]="up"></div>
        <span class="soft">0 means unlimited.</span>
        <div class="buttons"><button class="btn default">OK</button><button class="btn" type="button" (click)="store.dialog = undefined">Cancel</button></div>
      </form>
    </app-window>`,
  styles: [STYLES],
})
export class LimitsDialogComponent {
  down: number;
  up: number;

  constructor(readonly store: StoreService, private readonly api: ApiService) {
    this.down = Math.round((store.current?.dl_limit_bps ?? 0) / 1024);
    this.up = Math.round((store.current?.ul_limit_bps ?? 0) / 1024);
  }

  save(): void {
    const d = this.store.dialog;
    const patch = { dl_limit_bps: Math.max(0, Math.round((this.down || 0) * 1024)), ul_limit_bps: Math.max(0, Math.round((this.up || 0) * 1024)) };
    this.store.dialog = undefined;
    if (d?.kind === 'limits') void this.store.attempt(() => Promise.all(d.hashes.map((h) => this.api.update(h, patch))));
  }
}

@Component({
  selector: 'app-label-dialog',
  template: `
    <app-window title="Label" [width]="330" (closed)="store.dialog = undefined">
      <form (ngSubmit)="save()">
        <p><label for="label">Enter a label for the selected torrents:</label></p>
        <input id="label" name="label" type="text" maxlength="64" [(ngModel)]="label">
        <div class="buttons"><button class="btn default">OK</button><button class="btn" type="button" (click)="store.dialog = undefined">Cancel</button></div>
      </form>
    </app-window>`,
  styles: [STYLES],
})
export class LabelDialogComponent {
  label: string;

  constructor(readonly store: StoreService, private readonly api: ApiService) { this.label = store.current?.label ?? ''; }

  save(): void {
    const d = this.store.dialog;
    this.store.dialog = undefined;
    if (d?.kind === 'label') void this.store.attempt(() => Promise.all(d.hashes.map((h) => this.api.update(h, { label: this.label }))));
  }
}

@Component({
  selector: 'app-message-dialog',
  template: `
    <app-window title="uTorrent" [width]="380" (closed)="store.notice = undefined">
      <p>{{ store.notice }}</p>
      <div class="buttons"><button class="btn default" (click)="store.notice = undefined">OK</button></div>
    </app-window>`,
  styles: [STYLES],
})
export class MessageDialogComponent { constructor(readonly store: StoreService) {} }

@Component({
  selector: 'app-about-dialog',
  template: `
    <app-window title="About" [width]="380" (closed)="store.dialog = undefined">
      <p>uTorrent clone 1.0<br>KEBS winter internship project</p>
      <p class="soft">A study of the BitTorrent protocol. Not affiliated with uTorrent or its owners.</p>
      <div class="buttons"><button class="btn default" (click)="store.dialog = undefined">OK</button></div>
    </app-window>`,
  styles: [STYLES],
})
export class AboutDialogComponent { constructor(readonly store: StoreService) {} }
