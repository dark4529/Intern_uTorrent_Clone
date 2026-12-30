import { Component } from '@angular/core';
import { ApiService } from '../api.service';
import { TorrentFile } from '../models';
import { StoreService } from '../store.service';
import { PollingTab } from './polling-tab';

export const PRIORITIES = ["Don't download", 'Low', 'Normal', 'High'];

@Component({
  selector: 'app-files-tab',
  template: `
    <div *ngIf="streamingFileIndex !== null" style="background: #111; padding: 8px; border-bottom: 1px solid #333;">
      <div style="display: flex; justify-content: space-between; align-items: center; color: #eee; margin-bottom: 6px; font-size: 12px;">
        <span>Live HTTP 206 Sequential Stream (Playing while downloading)</span>
        <button type="button" (click)="streamingFileIndex = null" style="color: #111; background: #eee; border: 1px solid #999; padding: 2px 8px; cursor: pointer;">Close Player</button>
      </div>
      <video [src]="api.streamUrl(hash, streamingFileIndex)" controls autoplay style="width: 100%; max-height: 220px; background: #000;"></video>
    </div>
    <ng-container *ngIf="data as list">
      <table class="grid">
        <thead><tr>
          <th resizable style="width: 380px">Name</th><th resizable class="num" style="width: 76px">Size</th><th resizable class="num" style="width: 76px">Unpacked</th>
          <th resizable class="num" style="width: 76px">Done</th><th resizable style="width: 110px">%</th><th resizable class="num" style="width: 72px">First Piece</th>
          <th resizable class="num" style="width: 66px"># Pieces</th><th resizable style="width: 100px">Priority</th><th resizable style="width: 120px">Extracted</th><th></th>
        </tr></thead>
        <tbody>
          <tr *ngFor="let f of list; trackBy: byIndex" [class.selected]="selected.has(f.index)" [class.soft]="f.priority === 0" (mousedown)="select($event, f.index)" (contextmenu)="menu($event, f)">
            <td [title]="f.path">{{ shortPath(f.path) }}</td>
            <td class="num">{{ f.size | bytes }}</td>
            <td class="num">{{ f.original_size | bytes }}</td>
            <td class="num">{{ f.done | bytes }}</td>
            <td><div class="bar" [class.green]="f.done === f.size" [class.grey]="f.priority === 0"><i [style.width.%]="percent(f)"></i><span>{{ percent(f).toFixed(1) }}%</span></div></td>
            <td class="num">{{ f.first_piece }}</td>
            <td class="num">{{ f.pieces }}</td>
            <td>{{ priorities[f.priority] }}</td>
            <td [title]="f.extraction?.error || ''">{{ extraction(f) }}</td>
            <td></td>
          </tr>
        </tbody>
      </table>
      <div *ngIf="list.length === 0" class="empty">The file list arrives with the metadata, as soon as a peer is connected.</div>
    </ng-container>`,
})
export class FilesTabComponent extends PollingTab<TorrentFile[]> {
  readonly priorities = PRIORITIES;
  selected: ReadonlySet<number> = new Set();
  streamingFileIndex: number | null = null;
  private anchor = 0;

  constructor(readonly api: ApiService, private readonly store: StoreService) { super(); }
  protected load(): Promise<TorrentFile[]> { return this.api.files(this.hash); }
  protected reset(): void { this.selected = new Set(); this.streamingFileIndex = null; }
  byIndex(_i: number, f: TorrentFile): number { return f.index; }

  shortPath(p: string): string { return (this.data?.length ?? 0) > 1 ? p.slice(p.indexOf('/') + 1) : p; }
  percent(f: TorrentFile): number { return f.size > 0 ? Math.floor((f.done / f.size) * 1000) / 10 : 100; }

  extraction(f: TorrentFile): string {
    switch (f.extraction?.state) {
      case 'queued': return 'Waiting';
      case 'running': return `${(f.extraction.progress * 100).toFixed(1)}%`;
      case 'done': return 'Yes';
      case 'error': return 'Failed';
      default: return '';
    }
  }

  select(e: MouseEvent, index: number): void {
    if (e.button === 2 && this.selected.has(index)) return;
    if (e.shiftKey) {
      const [a, b] = [this.anchor, index].sort((x, y) => x - y);
      this.selected = new Set(Array.from({ length: b - a + 1 }, (_, i) => a + i));
      return;
    }
    this.anchor = index;
    const next = new Set(e.ctrlKey ? this.selected : []);
    if (!next.delete(index)) next.add(index);
    this.selected = next;
  }

  menu(e: MouseEvent, f: TorrentFile): void {
    const set = (priority: number) => ({
      label: priority === 0 ? "Don't Download" : `${this.priorities[priority]} Priority`, checked: f.priority === priority,
      action: () => void this.store.attempt(async () => { this.data = await this.api.prioritise(this.hash, Array.from(this.selected), priority); }),
    });
    this.store.openMenu(e, [
      set(3), set(2), set(1), set(0), null,
      { label: 'Stream Video Live (Sequential)', disabled: f.size === 0, action: () => { this.streamingFileIndex = f.index; } },
      { label: 'Save a Copy...', disabled: f.done !== f.size, action: () => { location.href = this.api.contentUrl(this.hash, f.index); } },
    ]);
  }
}