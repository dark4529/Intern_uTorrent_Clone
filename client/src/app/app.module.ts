import { HttpClientModule } from '@angular/common/http';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BrowserModule } from '@angular/platform-browser';
import { AppComponent } from './app.component';
import { DetailsComponent } from './details.component';
import { AddDialogComponent } from './dialogs/add-dialog.component';
import { CreateDialogComponent } from './dialogs/create-dialog.component';
import { FolderPickerComponent } from './dialogs/folder-picker.component';
import { PreferencesDialogComponent } from './dialogs/preferences-dialog.component';
import { AboutDialogComponent, AddUrlDialogComponent, LabelDialogComponent, LimitsDialogComponent, MessageDialogComponent, RemoveDialogComponent } from './dialogs/small-dialogs.component';
import { WindowComponent } from './dialogs/window.component';
import { BytesPipe, DurationPipe, SpeedPipe } from './format';
import { IconComponent } from './icon.component';
import { ResizableDirective } from './resizable.directive';
import { FilesTabComponent } from './tabs/files-tab.component';
import { InfoTabComponent } from './tabs/info-tab.component';
import { LoggerTabComponent } from './tabs/logger-tab.component';
import { PeersTabComponent } from './tabs/peers-tab.component';
import { PiecesTabComponent } from './tabs/pieces-tab.component';
import { SpeedTabComponent } from './tabs/speed-tab.component';
import { TrackersTabComponent } from './tabs/trackers-tab.component';
import { TorrentListComponent } from './torrent-list.component';

@NgModule({
  imports: [BrowserModule, FormsModule, HttpClientModule],
  declarations: [
    AppComponent, TorrentListComponent, DetailsComponent, IconComponent, ResizableDirective, BytesPipe, SpeedPipe, DurationPipe,
    FilesTabComponent, InfoTabComponent, PeersTabComponent, TrackersTabComponent, PiecesTabComponent, SpeedTabComponent, LoggerTabComponent,
    WindowComponent, FolderPickerComponent, AddDialogComponent, CreateDialogComponent, PreferencesDialogComponent,
    AddUrlDialogComponent, RemoveDialogComponent, LimitsDialogComponent, LabelDialogComponent, MessageDialogComponent, AboutDialogComponent,
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
