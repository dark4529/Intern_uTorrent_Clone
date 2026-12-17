import { Component } from '@angular/core';
import { ApiService } from '../api.service';
import { Trackers } from '../models';
import { PollingTab } from './polling-tab';

@Component({
  selector: 'app-trackers-tab',
  template: `
    <table *ngIf="data as d" class="grid">
      <thead><tr>
        <th resizable style="width: 340px">Name</th><th resizable style="width: 200px">Status</th><th resizable style="width: 90px">Update In</th>
        <th resizable class="num" style="width: 60px">Seeds</th><th resizable class="num" style="width: 60px">Peers</th><th></th>
      </tr></thead>
      <tbody>
        <tr><td>[DHT]</td><td>{{ d.dht.status }}</td><td>{{ d.dht.next_in | duration }}</td><td></td><td class="num">{{ d.dht.peers }}</td><td></td></tr>
        <tr><td>[Peer Exchange]</td><td>{{ d.dht.status === 'disabled' ? 'disabled' : 'working' }}</td><td></td><td></td><td></td><td></td></tr>
        <tr *ngFor="let t of d.trackers"><td>{{ t.url }}</td><td [title]="t.message">{{ t.status === 'error' ? t.message : t.status === 'idle' ? 'waiting' : t.status }}</td><td>{{ t.next_in | duration }}</td>
          <td class="num">{{ t.seeds }}</td><td class="num">{{ t.peers }}</td><td></td></tr>
      </tbody>
    </table>`,
})
export class TrackersTabComponent extends PollingTab<Trackers> {
  constructor(private readonly api: ApiService) { super(); }
  protected load(): Promise<Trackers> { return this.api.trackers(this.hash); }
}
