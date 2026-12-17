import { Component } from '@angular/core';
import { ApiService } from '../api.service';
import { PieceMap } from '../models';
import { Piece, decodePieces } from './piece-data';
import { PollingTab } from './polling-tab';

@Component({
  selector: 'app-pieces-tab',
  template: `
    <div class="legend">
      <span><i class="have"></i>Verified ({{ counts.have }})</span>
      <span><i class="active"></i>In progress ({{ counts.active }})</span>
      <span><i></i>Available from peers ({{ counts.available }})</span>
      <span><i class="none"></i>Not available ({{ counts.none }})</span>
    </div>
    <div class="map">
      <i *ngFor="let p of pieces; trackBy: byIndex" [class]="p.kind" [title]="p.hint"></i>
    </div>`,
  styles: [`
    :host { display: block; padding: 8px 10px; }
    .legend { display: flex; gap: 16px; margin-bottom: 8px; }
    .legend span { display: flex; align-items: center; gap: 5px; }
    .map { display: flex; flex-wrap: wrap; gap: 1px; }
    i { width: 10px; height: 10px; border: 1px solid #9dbfe0; background: #e4effa; }
    i.have { background: #6aad45; border-color: #4d8a2c; }
    i.active { background: #f0b429; border-color: #b9820c; }
    i.none { background: #fff; border-color: #cfcfcf; }
  `],
})
export class PiecesTabComponent extends PollingTab<PieceMap> {
  /** Worked out once for each answer, because there can be thousands of squares. */
  pieces: { index: number; kind: string; hint: string }[] = [];
  counts = { have: 0, active: 0, available: 0, none: 0 };

  constructor(private readonly api: ApiService) { super(); }
  protected load(): Promise<PieceMap> { return this.api.pieces(this.hash); }
  protected reset(): void { this.pieces = []; this.counts = { have: 0, active: 0, available: 0, none: 0 }; }
  protected received(map: PieceMap): void {
    this.reset();
    this.pieces = decodePieces(map).map((p) => {
      const kind = this.kind(p);
      this.counts[kind]++;
      return { index: p.index, kind, hint: this.hint(p) };
    });
  }
  byIndex(index: number): number { return index; }

  private kind(p: Piece): 'have' | 'active' | 'available' | 'none' { return p.have ? 'have' : p.blocks > 0 ? 'active' : p.availability > 0 ? 'available' : 'none'; }
  private hint(p: Piece): string {
    return `Piece ${p.index}: ${p.have ? 'verified' : p.blocks > 0 ? `${p.received} of ${p.blocks} blocks` : 'missing'}, held by ${p.availability} peer${p.availability === 1 ? '' : 's'}`;
  }
}
