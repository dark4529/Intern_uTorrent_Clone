import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { ApiService } from '../api.service';
import { FolderListing } from '../models';

/** Browses the disks of the computer the client runs on. */
@Component({
  selector: 'app-folder-picker',
  template: `
    <app-window [title]="files ? 'Select File or Folder' : 'Select Folder'" [width]="520" (closed)="closed.emit()">
      <div class="where"><button class="btn" [disabled]="!listing || listing.parent === null" (click)="open(listing!.parent!)">Up</button><input type="text" aria-label="Folder" [value]="listing?.path || ''" (keydown.enter)="open($any($event.target).value)"></div>
      <div class="list">
        <ng-container *ngFor="let e of listing?.entries">
          <button *ngIf="e.folder || files" [class.selected]="selected === e.path" (click)="selected = e.path" (dblclick)="e.folder ? open(e.path) : picked.emit(e.path)">
            <app-icon [name]="e.folder ? 'folder' : 'file'"></app-icon><span>{{ e.name }}</span><small>{{ e.folder ? '' : (e.size | bytes) }}</small>
          </button>
        </ng-container>
      </div>
      <p *ngIf="error" class="error">{{ error }}</p>
      <div class="buttons"><button class="btn default" [disabled]="!selected && !listing?.path" (click)="picked.emit(selected || listing!.path)">Select</button><button class="btn" (click)="closed.emit()">Cancel</button></div>
    </app-window>`,
  styles: [`
    .where { display: flex; gap: 6px; margin-bottom: 6px; } .where input { flex: 1; } .where .btn { min-width: 44px; }
    .list { height: 300px; background: var(--surface); border: 1px solid #9a9a9a; overflow: auto; }
    .list button { display: flex; align-items: center; gap: 6px; width: 100%; height: 21px; padding: 0 6px; border: 0; background: none; text-align: left; }
    .list button:hover { background: var(--hover); } .list button.selected { background: var(--select); }
    .list span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } small { font-size: inherit; }
    p { margin: 6px 0 0; }
    .buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  `],
})
export class FolderPickerComponent implements OnInit {
  @Input() start = '';
  /** Also list files, and allow one to be chosen. */
  @Input() files = false;
  @Output() readonly picked = new EventEmitter<string>();
  @Output() readonly closed = new EventEmitter<void>();
  listing?: FolderListing;
  selected = '';
  error = '';

  constructor(private readonly api: ApiService) {}

  async ngOnInit(): Promise<void> {
    await this.open(this.start);
    if (!this.listing) await this.open('');
  }
  async open(path: string): Promise<void> {
    try {
      this.listing = await this.api.folder(path);
      this.selected = '';
      this.error = '';
    } catch (e) { this.error = (e as Error).message; }
  }
}
