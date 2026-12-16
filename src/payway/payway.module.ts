import { Module } from '@nestjs/common';
import { PaywayClient } from './payway.client.js';

@Module({ providers: [PaywayClient], exports: [PaywayClient] })
export class PaywayModule {}
