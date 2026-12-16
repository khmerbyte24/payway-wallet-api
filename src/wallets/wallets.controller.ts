import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Access } from '../auth/access.decorator.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import { EntriesQueryDto, SpendDto, WalletParamsDto } from './dto/wallet-request.dto.js';
import {
  WalletDto,
  WalletEntriesResponse,
  WalletEntryDto,
  WalletEntryResponse,
  WalletsResponse,
} from './dto/wallet-response.dto.js';
import { WalletsService } from './wallets.service.js';

@ApiTags('wallets')
@Access('server')
@ApiBadRequestResponse({ type: ErrorResponse })
@Controller('wallets/:userId')
export class WalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get()
  @Access('admin')
  @ApiOperation({ summary: 'Get the balance of each currency the user holds' })
  @ApiOkResponse({ type: WalletsResponse })
  async balances(@Param() { userId }: WalletParamsDto): Promise<WalletsResponse> {
    const wallets = await this.wallets.getWallets(userId);
    return { success: true, data: wallets.map((wallet) => WalletDto.from(wallet)) };
  }

  @Get('entries')
  @Access('admin')
  @ApiOperation({ summary: 'List ledger entries, newest first' })
  @ApiOkResponse({ type: WalletEntriesResponse })
  async entries(
    @Param() { userId }: WalletParamsDto,
    @Query() query: EntriesQueryDto,
  ): Promise<WalletEntriesResponse> {
    const entries = await this.wallets.getEntries(userId, query);
    return { success: true, data: entries.map((entry) => WalletEntryDto.from(entry)) };
  }

  @Post('spend')
  @HttpCode(200)
  @ApiOperation({ summary: 'Pay for something from the wallet' })
  @ApiOkResponse({ type: WalletEntryResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'No wallet in this currency' })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Reference used for another amount' })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse, description: 'Insufficient balance' })
  async spend(
    @Param() { userId }: WalletParamsDto,
    @Body() dto: SpendDto,
  ): Promise<WalletEntryResponse> {
    return { success: true, data: WalletEntryDto.from(await this.wallets.spend(userId, dto)) };
  }
}
