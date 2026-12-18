import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Access } from '../auth/access.decorator.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { EntriesQueryDto, SpendDto, WalletParamsDto } from './dto/wallet-request.dto.js';
import { WalletDto, WalletEntryDto } from './dto/wallet-response.dto.js';
import { WalletsService } from './wallets.service.js';

@ApiTags('WALLET')
@Access('server')
@ApiBadRequestResponse({ type: ErrorResponse })
@Controller('wallet/:user_uid')
export class WalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get()
  @Access('admin')
  @ApiOperation({ summary: 'Get the balance of each currency the user holds' })
  @ApiResponseOf(WalletDto, { isArray: true })
  async balances(@Param() { user_uid }: WalletParamsDto): Promise<ResponseDto<WalletDto[]>> {
    const wallets = await this.wallets.getWallets(user_uid);
    return new ResponseDto(wallets.map((wallet) => WalletDto.from(wallet)));
  }

  @Get('entries')
  @Access('admin')
  @ApiOperation({ summary: 'List ledger entries, newest first' })
  @ApiResponseOf(WalletEntryDto, { isArray: true })
  async entries(
    @Param() { user_uid }: WalletParamsDto,
    @Query() query: EntriesQueryDto,
  ): Promise<ResponseDto<WalletEntryDto[]>> {
    const entries = await this.wallets.getEntries(user_uid, query);
    return new ResponseDto(entries.map((entry) => WalletEntryDto.from(entry)));
  }

  @Post('spend')
  @HttpCode(200)
  @ApiOperation({ summary: 'Pay for something from the wallet' })
  @ApiResponseOf(WalletEntryDto)
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'No wallet in this currency' })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Reference used for another amount' })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse, description: 'Insufficient balance' })
  async spend(
    @Param() { user_uid }: WalletParamsDto,
    @Body() dto: SpendDto,
  ): Promise<ResponseDto<WalletEntryDto>> {
    return new ResponseDto(WalletEntryDto.from(await this.wallets.spend(user_uid, dto)));
  }
}
