import { Component, ElementRef, ViewChild } from '@angular/core';
import { ApiService } from '../api.service';
import { formatBytes } from '../format';
import { SpeedSample } from '../models';
import { PollingTab } from './polling-tab';

const W = 1000, H = 200, WINDOW = 10 * 60_000;

@Component({
  selector: 'app-speed-tab',
  template: `
    <div class="legend"><span><i class="down"></i>Download</span><span><i class="up"></i>Upload</span><span class="soft">Last 10 minutes</span></div>
    <div class="plot">
      <div class="axis"><span *ngFor="let t of ticks" [style.bottom.%]="t.at * 100">{{ t.label }}</span></div>
      <div #area class="area" (pointermove)="hover($event)" (pointerleave)="cursor = undefined">
        <svg [attr.viewBox]="'0 0 ${W} ${H}'" preserveAspectRatio="none">
          <line *ngFor="let t of ticks" x1="0" x2="${W}" [attr.y1]="${H} * (1 - t.at)" [attr.y2]="${H} * (1 - t.at)" class="rule"/>
          <polyline class="up" [attr.points]="lines.up"/>
          <polyline class="down" [attr.points]="lines.down"/>
        </svg>
        <ng-container *ngIf="cursor as c">
          <div class="cross" [style.left.%]="c.x * 100"></div>
          <div class="tip" [style.left.%]="c.x * 100" [class.left]="c.x > 0.75">
            {{ time(c.sample.at) }}<br><i class="down"></i>{{ c.sample.down | speed: false }}<br><i class="up"></i>{{ c.sample.up | speed: false }}
          </div>
        </ng-container>
      </div>
      <div class="times"><span>-10 min</span><span>-5 min</span><span>now</span></div>
    </div>`,
  styles: [`
    :host { display: flex; flex-direction: column; height: 100%; padding: 8px 12px; }
    .legend { display: flex; gap: 16px; margin-bottom: 8px; }
    .legend span { display: flex; align-items: center; }
    i { display: inline-block; width: 14px; height: 2px; margin-right: 6px; vertical-align: 4px; }
    i.down { background: var(--green); } i.up { background: var(--blue); }
    .plot { position: relative; flex: 1; min-height: 60px; display: grid; grid-template: minmax(0, 1fr) 18px / 72px 1fr; }
    .axis { position: relative; }
    .axis span { position: absolute; right: 8px; transform: translateY(50%); color: var(--text-soft); font-size: 11px; }
    .area { position: relative; border: solid var(--line); border-width: 0 0 1px 1px; }
    svg { position: absolute; width: 100%; height: 100%; overflow: visible; }
    .rule { stroke: var(--line-soft); vector-effect: non-scaling-stroke; }
    polyline { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
    polyline.down { stroke: var(--green); } polyline.up { stroke: var(--blue); }
    .times { grid-column: 2; display: flex; justify-content: space-between; color: var(--text-soft); font-size: 11px; line-height: 18px; }
    .cross { position: absolute; top: 0; bottom: 0; width: 1px; background: #8a8a8a; }
    .tip { position: absolute; top: 4px; margin-left: 8px; padding: 3px 8px; background: #fffff0; border: 1px solid #8a8a8a; white-space: nowrap; pointer-events: none; font-variant-numeric: tabular-nums; }
    .tip.left { transform: translateX(-100%); margin-left: -8px; }
  `],
})
export class SpeedTabComponent extends PollingTab<SpeedSample[]> {
  @ViewChild('area', { static: true }) private readonly area!: ElementRef<HTMLElement>;
  protected interval = 5000;
  ticks: { at: number; label: string }[] = [];
  lines = { down: '', up: '' };
  cursor?: { x: number; sample: SpeedSample };
  private points: { x: number; sample: SpeedSample }[] = [];

  constructor(private readonly api: ApiService) { super(); }
  protected load(): Promise<SpeedSample[]> { return this.api.speed(); }
  protected reset(): void { this.received([]); }

  protected received(samples: SpeedSample[]): void {
    const now = Date.now();
    this.points = samples.map((sample) => ({ x: 1 - (now - Date.parse(sample.at)) / WINDOW, sample })).filter((p) => p.x >= 0);
    const max = this.points.reduce((n, { sample: s }) => Math.max(n, s.down, s.up), 100 * 1024);
    const unit = 1024 ** Math.floor(Math.log(max) / Math.log(1024));
    const step = [1, 2, 4, 8, 20, 40, 80, 200, 400, 800, 1024].find((s) => s * unit * 4 >= max * 1.02) ?? 1024;
    const top = step * unit * 4;
    this.ticks = [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: at === 0 ? '0' : `${formatBytes(top * at)}/s` }));
    const line = (k: 'down' | 'up'): string => this.points.map((p) => `${(p.x * W).toFixed(1)},${(H * (1 - p.sample[k] / top)).toFixed(1)}`).join(' ');
    this.lines = { down: line('down'), up: line('up') };
  }

  hover(e: PointerEvent): void {
    const box = this.area.nativeElement.getBoundingClientRect();
    const at = (e.clientX - box.left) / box.width;
    this.cursor = [...this.points].sort((a, b) => Math.abs(a.x - at) - Math.abs(b.x - at))[0];
  }
  time(s: string): string { return new Date(s).toLocaleTimeString(); }
}
