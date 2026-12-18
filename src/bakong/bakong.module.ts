import { Module } from '@nestjs/common';
import { BakongClient } from './bakong.client.js';

@Module({ providers: [BakongClient], exports: [BakongClient] })
export class BakongModule {}
