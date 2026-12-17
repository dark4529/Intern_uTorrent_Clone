import { Directive, Input, OnChanges, OnDestroy, OnInit } from '@angular/core';
import { EMPTY, Subscription, from, timer } from 'rxjs';
import { catchError, exhaustMap } from 'rxjs/operators';

/** Base of every tab: reloads its data regularly while it is open, and at once when another torrent is selected. */
@Directive()
export abstract class PollingTab<T> implements OnInit, OnChanges, OnDestroy {
  @Input() hash = '';
  data?: T;
  protected interval = 1000;
  private subscription?: Subscription;

  protected abstract load(): Promise<T>;
  /** Called after new data has arrived. */
  protected received(_data: T): void { /* most tabs show the data as it is */ }
  /** Called when another torrent has been selected. */
  protected reset(): void { /* nothing to forget */ }

  ngOnChanges(): void { this.restart(); }
  ngOnInit(): void { if (!this.subscription) this.restart(); }
  ngOnDestroy(): void { this.subscription?.unsubscribe(); }

  private restart(): void {
    this.subscription?.unsubscribe(); // also drops an answer for the previous torrent that is still on its way
    this.data = undefined;
    this.reset();
    this.subscription = timer(0, this.interval)
      .pipe(exhaustMap(() => from(this.load()).pipe(catchError(() => EMPTY))))
      .subscribe((data) => { this.data = data; this.received(data); });
  }
}
