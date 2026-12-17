import { Component } from '@angular/core';
import { StoreService } from './store.service';

@Component({
  selector: 'app-details',
  template: `
    <div class="tabs" role="tablist">
      <button *ngFor="let t of tabs" role="tab" [attr.aria-selected]="tab === t" [class.on]="tab === t" (click)="tab = t">{{ t }}</button>
    </div>
    <div class="body">
      <app-speed-tab *ngIf="tab === 'Speed'"></app-speed-tab>
      <app-logger-tab *ngIf="tab === 'Logger'"></app-logger-tab>
      <ng-container *ngIf="tab !== 'Speed' && tab !== 'Logger'">
        <ng-container *ngIf="store.current as torrent; else nothing" [ngSwitch]="tab">
          <app-files-tab *ngSwitchCase="'Files'" [hash]="torrent.info_hash"></app-files-tab>
          <app-info-tab *ngSwitchCase="'Info'" [hash]="torrent.info_hash"></app-info-tab>
          <app-peers-tab *ngSwitchCase="'Peers'" [hash]="torrent.info_hash"></app-peers-tab>
          <app-trackers-tab *ngSwitchCase="'Trackers'" [hash]="torrent.info_hash"></app-trackers-tab>
          <app-pieces-tab *ngSwitchCase="'Pieces'" [hash]="torrent.info_hash"></app-pieces-tab>
        </ng-container>
        <ng-template #nothing><div class="empty">Select a torrent to see its details.</div></ng-template>
      </ng-container>
    </div>`,
  styles: [`
    :host { display: flex; flex-direction: column; min-height: 0; }
    .tabs { display: flex; flex: none; height: 24px; padding: 2px 4px 0; border-bottom: 1px solid var(--line); }
    .tabs button { height: 22px; padding: 0 12px; background: none; border: 1px solid transparent; border-bottom: 0; }
    .tabs button:hover { background: var(--hover); }
    .tabs button.on { height: 23px; background: var(--surface); border-color: var(--line); }
    .body { flex: 1; min-height: 0; overflow: auto; background: var(--surface); }
  `],
})
export class DetailsComponent {
  readonly tabs = ['Files', 'Info', 'Peers', 'Trackers', 'Pieces', 'Speed', 'Logger'];
  tab = 'Files';
  constructor(readonly store: StoreService) {}
}
