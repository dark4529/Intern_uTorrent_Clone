import { Component } from '@angular/core';
import { ApiService } from '../api.service';
import { PieceMap } from '../models';
import { Piece, decodePieces } from './piece-data';
import { PollingTab } from './polling-tab';

interface PieceRow {
  index: number;
  kind: 'have' | 'active' | 'available' | 'none';
  status: string;
  blocksText: string;
  availability: number;
  hint: string;
}

@Component({
  selector: 'app-pieces-tab',
  template: `
    <div class="toolbar">
      <div class="legend">
        <span><i class="have"></i>Verified ({{ counts.have }})</span>
        <span><i class="active"></i>In progress ({{ counts.active }})</span>
        <span><i></i>Available from peers ({{ counts.available }})</span>
        <span><i class="none"></i>Not available ({{ counts.none }})</span>
      </div>
      <div class="view-toggle">
        <button type="button" [class.selected]="viewMode === 'grid'" (click)="viewMode = 'grid'">Grid</button>
        <button type="button" [class.selected]="viewMode === 'list'" (click)="viewMode = 'list'">List</button>
      </div>
    </div>

    <div class="map" *ngIf="viewMode === 'grid'">
      <i *ngFor="let p of pieces; trackBy: byIndex" [class]="p.kind" [title]="p.hint"></i>
    </div>

    <div class="table-wrap" *ngIf="viewMode === 'list'">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Status</th>
            <th>Blocks</th>
            <th>Availability</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let p of pieces; trackBy: byIndex">
            <td>{{ p.index }}</td>
            <td><span class="status-cell"><i [class]="p.kind"></i>{{ p.status }}</span></td>
            <td>{{ p.blocksText }}</td>
            <td>{{ p.availability }} {{ p.availability === 1 ? 'peer' : 'peers' }}</td>
          </tr>
        </tbody>
      </table>
    </div>`,
  styles: [`
    :host { display: block; padding: 8px 10px; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 8px; }
    .legend { display: flex; flex-wrap: wrap; gap: 16px; }
    .legend span, .status-cell { display: inline-flex; align-items: center; gap: 5px; }
    .view-toggle { display: inline-flex; border: 1px solid #b5b5b5; border-radius: 3px; overflow: hidden; }
    .view-toggle button { border: 0; background: #f5f5f5; padding: 2px 10px; font-size: 12px; cursor: pointer; }
    .view-toggle button + button { border-left: 1px solid #b5b5b5; }
    .view-toggle button.selected { background: #3b7dd8; color: #fff; font-weight: 600; }
    .map { display: flex; flex-wrap: wrap; gap: 1px; }
    i { display: inline-block; width: 10px; height: 10px; border: 1px solid #9dbfe0; background: #e4effa; flex-shrink: 0; }
    i.have { background: #6aad45; border-color: #4d8a2c; }
    i.active { background: #f0b429; border-color: #b9820c; }
    i.none { background: #fff; border-color: #cfcfcf; }
    .table-wrap { max-height: 220px; overflow-y: auto; border: 1px solid #d4d4d4; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }
    th, td { padding: 4px 8px; border-bottom: 1px solid #ececec; }
    th { position: sticky; top: 0; background: #f3f3f3; border-bottom: 1px solid #d4d4d4; font-weight: 600; }
    tbody tr:hover { background: #f7faff; }
  `],
})
export class PiecesTabComponent extends PollingTab<PieceMap> {
  /** Worked out once for each answer, because there can be thousands of squares. */
  pieces: PieceRow[] = [];
  counts = { have: 0, active: 0, available: 0, none: 0 };
  viewMode: 'grid' | 'list' = 'grid';

  constructor(private readonly api: ApiService) { super(); }
  protected load(): Promise<PieceMap> { return this.api.pieces(this.hash); }
  protected reset(): void { this.pieces = []; this.counts = { have: 0, active: 0, available: 0, none: 0 }; }
  protected received(map: PieceMap): void {
    this.reset();
    this.pieces = decodePieces(map).map((p) => {
      const kind = this.kind(p);
      this.counts[kind]++;
      return {
        index: p.index,
        kind,
        status: this.statusLabel(kind),
        blocksText: p.have ? 'Complete' : p.blocks > 0 ? `${p.received} / ${p.blocks}` : '—',
        availability: p.availability,
        hint: this.hint(p),
      };
    });
  }
  byIndex(index: number): number { return index; }

  private kind(p: Piece): 'have' | 'active' | 'available' | 'none' {
    return p.have ? 'have' : p.blocks > 0 ? 'active' : p.availability > 0 ? 'available' : 'none';
  }
  private statusLabel(kind: 'have' | 'active' | 'available' | 'none'): string {
    return kind === 'have' ? 'Verified' : kind === 'active' ? 'In progress' : kind === 'available' ? 'Available' : 'Not available';
  }
  private hint(p: Piece): string {
    return `Piece ${p.index}: ${p.have ? 'verified' : p.blocks > 0 ? `${p.received} of ${p.blocks} blocks` : 'missing'}, held by ${p.availability} peer${p.availability === 1 ? '' : 's'}`;
  }
}