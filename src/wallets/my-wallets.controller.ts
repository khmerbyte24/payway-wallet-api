import { Controller, Get, Query } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Access, CurrentUser } from '../auth/access.decorator.js';
import type { User } from '../auth/user.model.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { EntriesQueryDto } from './dto/wallet-request.dto.js';
import { WalletDto, WalletEntryDto } from './dto/wallet-response.dto.js';
import { WalletsService } from './wallets.service.js';

/** The user always comes from the token, never from the request. */
@ApiTags('ME')
@Access('user')
@Controller('me/wallets')
export class MyWalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get()
  @ApiOperation({ summary: 'Get my balance in each currency' })
  @ApiResponseOf(WalletDto, { isArray: true })
  async balances(@CurrentUser() user: User): Promise<ResponseDto<WalletDto[]>> {
    const wallets = await this.wallets.getWallets(user.uid);
    return new ResponseDto(wallets.map((wallet) => WalletDto.from(wallet)));
  }

  @Get('entries')
  @ApiOperation({ summary: 'List my wallet history, newest first' })
  @ApiResponseOf(WalletEntryDto, { isArray: true })
  @ApiBadRequestResponse({ type: ErrorResponse })
  async entries(
    @CurrentUser() user: User,
    @Query() query: EntriesQueryDto,
  ): Promise<ResponseDto<WalletEntryDto[]>> {
    const entries = await this.wallets.getEntries(user.uid, query);
    return new ResponseDto(entries.map((entry) => WalletEntryDto.from(entry)));
  }
}
