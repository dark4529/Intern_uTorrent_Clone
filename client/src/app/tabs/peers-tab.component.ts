import { Component } from '@angular/core';
import { ApiService } from '../api.service';
import { Peer } from '../models';
import { PollingTab } from './polling-tab';

@Component({
  selector: 'app-peers-tab',
  template: `
    <ng-container *ngIf="data as list">
      <table class="grid">
        <thead><tr>
          <th resizable style="width: 150px">IP</th><th resizable style="width: 130px">Client</th>
          <th resizable style="width: 60px" title="D/d downloading, U/u uploading (small letter: wanted, but choked), I incoming, S snubbed, P on parole after a bad piece">Flags</th>
          <th resizable style="width: 110px">%</th><th resizable class="num" style="width: 86px">Down Speed</th><th resizable class="num" style="width: 86px">Up Speed</th>
          <th resizable class="num" style="width: 60px">Reqs</th><th resizable class="num" style="width: 86px">Downloaded</th><th resizable class="num" style="width: 86px">Uploaded</th><th></th>
        </tr></thead>
        <tbody>
          <tr *ngFor="let p of list; trackBy: byAddress">
            <td>{{ p.ip }}:{{ p.port }}</td><td>{{ p.client }}</td><td>{{ p.flags }}</td>
            <td><div class="bar" [class.green]="p.progress === 1"><i [style.width.%]="p.progress * 100"></i><span>{{ (p.progress * 100).toFixed(1) }}%</span></div></td>
            <td class="num">{{ p.dl_speed_bps | speed }}</td><td class="num">{{ p.ul_speed_bps | speed }}</td>
            <td class="num">{{ p.requests || '' }}</td>
            <td class="num">{{ p.downloaded | bytes: true }}</td><td class="num">{{ p.uploaded | bytes: true }}</td><td></td>
          </tr>
        </tbody>
      </table>
      <div *ngIf="list.length === 0" class="empty">No peers are connected.</div>
    </ng-container>`,
})
export class PeersTabComponent extends PollingTab<Peer[]> {
  constructor(private readonly api: ApiService) { super(); }
  protected load(): Promise<Peer[]> { return this.api.peers(this.hash); }
  byAddress(_i: number, p: Peer): string { return `${p.ip}:${p.port}`; }
}
