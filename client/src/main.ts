import { enableProdMode } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import { AppModule } from './app/app.module';

if (location.port !== '4200') enableProdMode(); // ng serve keeps the extra checks of development mode

platformBrowserDynamic().bootstrapModule(AppModule).catch((err) => console.error(err));
