import { Controller, Get, Query } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Access, CurrentUser } from '../auth/access.decorator.js';
import { User } from '../auth/user.entity.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import { EntriesQueryDto } from './dto/wallet-request.dto.js';
import {
  WalletDto,
  WalletEntriesResponse,
  WalletEntryDto,
  WalletsResponse,
} from './dto/wallet-response.dto.js';
import { WalletsService } from './wallets.service.js';

/** The user always comes from the token, never from the request. */
@ApiTags('me')
@Access('user')
@Controller('me/wallets')
export class MyWalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get()
  @ApiOperation({ summary: 'Get my balance in each currency' })
  @ApiOkResponse({ type: WalletsResponse })
  async balances(@CurrentUser() user: User): Promise<WalletsResponse> {
    const wallets = await this.wallets.getWallets(user.id);
    return { success: true, data: wallets.map((wallet) => WalletDto.from(wallet)) };
  }

  @Get('entries')
  @ApiOperation({ summary: 'List my wallet history, newest first' })
  @ApiOkResponse({ type: WalletEntriesResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  async entries(
    @CurrentUser() user: User,
    @Query() query: EntriesQueryDto,
  ): Promise<WalletEntriesResponse> {
    const entries = await this.wallets.getEntries(user.id, query);
    return { success: true, data: entries.map((entry) => WalletEntryDto.from(entry)) };
  }
}
