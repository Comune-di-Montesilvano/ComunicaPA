import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { AppConfiguration } from '../config/configuration.js';
import { HealthController } from './health.controller.js';
import { HEALTH_REDIS, HealthService } from './health.service.js';

@Module({
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      // Client dedicato, stesso pattern di OidcFlowService: con Redis giù il ping fallisce
      // invece di restare in coda (THROTTLE_REDIS ha maxRetriesPerRequest: null).
      provide: HEALTH_REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfiguration, true>) =>
        new Redis(config.get('redis.url', { infer: true }), { lazyConnect: true, maxRetriesPerRequest: 2 }),
    },
  ],
})
export class HealthModule {}
