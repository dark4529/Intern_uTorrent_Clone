import { Component, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { ApiService } from '../api.service';
import { Picked, readInputFiles } from '../dropped-files';
import { formatBytes, formatDuration } from '../format';
import { Job } from '../models';
import { StoreService } from '../store.service';

@Component({
  selector: 'app-create-dialog',
  template: `
    <app-window title="Create New Torrent" [width]="540" (closed)="close()">
      <fieldset [disabled]="working">
        <legend>Select Source</legend>
        <input type="text" aria-label="Source" placeholder="Path of a file or folder on this computer" [readOnly]="!!picked" [ngModel]="sourceText" (ngModelChange)="path = $event">
        <div class="line">
          <button class="btn" (click)="picking = true">Browse...</button>
          <button class="btn" (click)="one.click()">Upload Files...</button>
          <button class="btn" (click)="folder.click()">Upload Folder...</button>
          <button *ngIf="picked" class="btn" (click)="picked = undefined">Clear</button>
        </div>
        <span class="soft">Browse reads the file where it is. Upload sends a copy through the browser first.</span>
        <input #one type="file" multiple hidden (change)="take($event)"><input #folder type="file" webkitdirectory hidden (change)="take($event)">
      </fieldset>
      <fieldset [disabled]="working">
        <legend>Compression</legend>
        <div class="line">
          <label><input type="checkbox" [(ngModel)]="compress">Compress each file before sharing</label>
          <label class="right">Level: <select [(ngModel)]="level" [disabled]="!compress"><option *ngFor="let l of levels" [ngValue]="l">{{ l }}{{ l === 1 ? ' (fastest)' : l === 6 ? ' (normal)' : l === 9 ? ' (smallest)' : '' }}</option></select></label>
        </div>
      </fieldset>
      <fieldset [disabled]="working">
        <legend>Torrent Properties</legend>
        <div class="field"><label for="trackers">Trackers:</label><textarea id="trackers" rows="3" [(ngModel)]="trackers"></textarea></div>
        <div class="field"><label for="comment">Comment:</label><input id="comment" type="text" [(ngModel)]="comment"></div>
        <div class="field">
          <label for="piece">Piece Size:</label>
          <span class="line">
            <select id="piece" [(ngModel)]="pieceLength"><option [ngValue]="0">(auto detect)</option><option *ngFor="let p of pieceSizes" [ngValue]="p.value">{{ p.text }}</option></select>
            <label><input type="checkbox" [(ngModel)]="private">Private torrent (no DHT or peer exchange)</label>
          </span>
        </div>
      </fieldset>
      <div *ngIf="progress as p" class="progress">
        <div class="bar" [class.green]="job?.status === 'done'"><i [style.width.%]="p.value * 100"></i><span>{{ (p.value * 100).toFixed(1) }}%</span></div>
        <div>{{ p.text }}</div>
      </div>
      <p *ngIf="error" class="error">{{ error }}</p>
      <div *ngIf="job?.status === 'done'" class="buttons">
        <button class="btn" (click)="copyMagnet()">{{ copied ? 'Copied' : 'Copy Magnet URI' }}</button>
        <button class="btn" (click)="reset()">Create Another</button>
        <button class="btn default" (click)="close()">Close</button>
      </div>
      <div *ngIf="working" class="buttons">
        <button class="btn" (click)="stop()">Stop</button>
        <button *ngIf="!sent" class="btn default" (click)="close()">Hide</button>
      </div>
      <div *ngIf="!working && job?.status !== 'done'" class="buttons">
        <button class="btn default" [disabled]="!path.trim() && !picked" (click)="create()">Create</button>
        <button class="btn" (click)="close()">Close</button>
      </div>
    </app-window>
    <app-folder-picker *ngIf="picking" [files]="true" [start]="path" (picked)="choose($event)" (closed)="picking = false"></app-folder-picker>`,
  styles: [`
    fieldset { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
    .line { display: flex; align-items: center; gap: 6px; } .right { margin-left: auto; }
    .field { display: grid; grid-template-columns: 72px minmax(0, 1fr); align-items: start; } .field > label { line-height: 23px; } .field .line { gap: 16px; }
    .progress { margin: 10px 0 0; line-height: 20px; font-variant-numeric: tabular-nums; } .progress .bar { height: 18px; } .progress .bar span { line-height: 16px; }
    p { margin: 8px 0 0; }
    .buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  `],
})
export class CreateDialogComponent implements OnDestroy {
  readonly levels = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  readonly pieceSizes = Array.from({ length: 11 }, (_, i) => ({ value: 16384 * 2 ** i, text: i < 6 ? `${16 * 2 ** i} kB` : `${2 ** (i - 6)} MB` }));

  path = '';
  picked?: Picked;
  compress = true;
  level = 6;
  trackers = '';
  comment = '';
  pieceLength = 0;
  private = false;
  picking = false;
  error = '';
  copied = false;
  /** Progress of an upload from the browser. */
  sent?: { bytes: number; total: number; since: number };
  /** The last known state. It is kept after the job has ended, because the server drops finished jobs. */
  job?: Job;
  private upload?: AbortController;
  private readonly subscription: Subscription;

  constructor(readonly store: StoreService, private readonly api: ApiService) {
    const d = store.dialog;
    if (d?.kind === 'create' && d.files) this.picked = { name: d.name!, files: d.files };
    // Opened from the status bar while a job runs: show that job.
    else this.job = store.jobs.find((j) => j.status === 'running');
    this.subscription = store.updated.subscribe(() => this.follow());
    void store.attempt(async () => {
      const s = await api.settings();
      this.trackers = s.default_trackers.join('\n');
      this.level = s.compression_level;
    });
  }
  ngOnDestroy(): void { this.subscription.unsubscribe(); }

  private follow(): void {
    const now = this.store.jobs.find((j) => j.id === this.job?.id);
    if (!now || this.job!.status !== 'running') return;
    this.job = now;
    if (now.status === 'failed') this.error = now.error ?? 'The torrent could not be created';
  }

  get working(): boolean { return this.sent !== undefined || this.job?.status === 'running'; }
  get sourceText(): string {
    const p = this.picked;
    if (!p) return this.path;
    return `${p.name} (${p.files.length === 1 ? '' : `${p.files.length} files, `}${formatBytes(p.files.reduce((n, f) => n + f.file.size, 0))})`;
  }

  get progress(): { value: number; text: string } | undefined {
    const s = this.sent, j = this.job;
    if (s) {
      const speed = s.bytes / Math.max(1, (Date.now() - s.since) / 1000);
      const left = speed > 0 ? `, ${formatDuration((s.total - s.bytes) / speed)} left` : '';
      return { value: s.total ? s.bytes / s.total : 0, text: `Uploading: ${formatBytes(s.bytes)} of ${formatBytes(s.total)}, ${formatBytes(speed)}/s${left}` };
    }
    if (!j || j.status === 'failed' || j.status === 'cancelled') return undefined;
    if (j.status === 'done') {
      const total = (j.original_bytes / Math.max(1, j.output_bytes)).toFixed(1);
      return { value: 1, text: j.compressed ? `Seeding. ${formatBytes(j.original_bytes)} compressed to ${formatBytes(j.output_bytes)} (${total}:1) in ${formatDuration(j.compress_ms / 1000)}.` : 'Seeding.' };
    }
    const value = j.total ? j.done / j.total : 0;
    if (j.stage === 'hashing') return { value, text: `Hashing pieces: ${formatBytes(j.done)} of ${formatBytes(j.total)}` };
    const ratio = j.output_bytes ? ` (${(j.done / j.output_bytes).toFixed(1)}:1)` : '';
    return { value, text: `Compressing ${j.current_file}: ${formatBytes(j.done)} to ${formatBytes(j.output_bytes)}${ratio}, ${formatBytes(j.done / Math.max(0.1, j.compress_ms / 1000))}/s` };
  }

  choose(path: string): void { this.picked = undefined; this.path = path; this.picking = false; }
  take(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.files?.length) this.picked = readInputFiles(input.files);
    input.value = '';
  }
  reset(): void { this.job = undefined; this.picked = undefined; this.path = ''; this.copied = false; }

  async create(): Promise<void> {
    this.error = '';
    this.job = undefined;
    const options = {
      compress: this.compress, level: this.level, comment: this.comment, private: this.private, piece_length: this.pieceLength,
      trackers: this.trackers.split(/\s+/).filter(Boolean),
    };
    const p = this.picked, upload = this.upload = new AbortController();
    try {
      let upload_id: string | undefined;
      if (p) {
        const total = p.files.reduce((n, f) => n + f.file.size, 0), since = Date.now();
        this.sent = { bytes: 0, total, since };
        upload_id = await this.api.upload(p.name, p.files, upload.signal, (bytes) => { this.sent = { bytes, total, since }; });
      }
      this.job = await this.api.createJob({ ...options, ...(upload_id ? { upload_id } : { source: this.path.trim() }) });
    } catch (e) {
      if (!upload.signal.aborted) this.error = (e as Error).message;
    } finally { this.sent = undefined; }
  }

  stop(): void {
    this.upload?.abort();
    const j = this.job;
    if (j?.status === 'running') void this.store.attempt(() => this.api.cancelJob(j.id));
  }

  async copyMagnet(): Promise<void> {
    await this.store.attempt(async () => {
      await this.store.copy((await this.api.details(this.job!.info_hash!)).magnet);
      this.copied = true;
    });
  }

  close(): void {
    if (this.picking || this.sent) return; // closing would abort the upload; Stop does that explicitly
    if (this.job?.info_hash) this.store.selection = new Set([this.job.info_hash]);
    this.store.dialog = undefined;
  }
}
