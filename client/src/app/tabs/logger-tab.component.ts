import { Component } from '@angular/core';
import { ApiService } from '../api.service';
import { LogLine } from '../models';
import { PollingTab } from './polling-tab';

@Component({
  selector: 'app-logger-tab',
  template: `
    <div class="log selectable">
      <div *ngFor="let l of data" [class.error]="l.level === 'error'">[{{ time(l.at) }}] {{ l.torrent ? l.torrent + ': ' : '' }}{{ l.message }}</div>
    </div>`,
  styles: [`.log { padding: 4px 8px; } .log div { white-space: pre-wrap; overflow-wrap: anywhere; }`],
})
export class LoggerTabComponent extends PollingTab<LogLine[]> {
  protected interval = 2000;
  constructor(private readonly api: ApiService) { super(); }
  /** Newest first, so new lines are visible without scrolling. */
  protected async load(): Promise<LogLine[]> { return (await this.api.logs()).reverse(); }
  time(s: string): string { return new Date(s).toLocaleTimeString(); }
}
