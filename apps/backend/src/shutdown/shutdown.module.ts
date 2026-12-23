import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { ShutdownService } from './shutdown.service.js';

// @Global(): i servizi con cron che inviano a provider esterni iniettano
// ShutdownService senza importare il modulo uno per uno.
@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [ShutdownService],
  exports: [ShutdownService],
})
export class ShutdownModule {}
