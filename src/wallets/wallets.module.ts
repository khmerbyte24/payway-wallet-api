import { Module } from '@nestjs/common';
import { MyWalletsController } from './my-wallets.controller.js';
import { WalletsController } from './wallets.controller.js';
import { WalletsRepository } from './wallets.repository.js';
import { WalletsService } from './wallets.service.js';

@Module({
  controllers: [WalletsController, MyWalletsController],
  providers: [WalletsService, WalletsRepository],
  exports: [WalletsRepository],
})
export class WalletsModule {}
