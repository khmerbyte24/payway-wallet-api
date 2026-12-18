import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { hasValidDecimals, isSameAmount, MAX_DECIMALS } from '../common/money.js';
import type { EntriesQueryDto, SpendDto } from './dto/wallet-request.dto.js';
import type { WalletEntry } from './wallet-entry.model.js';
import type { Wallet } from './wallet.model.js';
import { WalletsRepository } from './wallets.repository.js';

@Injectable()
export class WalletsService {
  private readonly logger = new Logger(WalletsService.name);

  constructor(private readonly wallets: WalletsRepository) {}

  getWallets(userUid: string): Promise<Wallet[]> {
    return this.wallets.findByUser(userUid);
  }

  getEntries(userUid: string, query: EntriesQueryDto): Promise<WalletEntry[]> {
    return this.wallets.findEntries(userUid, query.currency, query.limit, query.before);
  }

  async spend(userUid: string, dto: SpendDto): Promise<WalletEntry> {
    const { amount, currency, reference } = dto;
    if (!hasValidDecimals(amount, currency)) {
      throw new BadRequestException(
        `${currency} amounts allow at most ${MAX_DECIMALS[currency]} decimal places`,
      );
    }

    const result = await this.wallets.spend(userUid, currency, amount, reference);
    switch (result.outcome) {
      case 'spent':
        this.logger.log(`User ${userUid} spent ${amount} ${currency} (${reference})`);
        return result.entry;
      case 'already-spent':
        if (!isSameAmount(result.entry.amount, -amount)) {
          throw new ConflictException(`Reference ${reference} was used for a different amount`);
        }
        return result.entry;
      case 'no-wallet':
        throw new NotFoundException(`User ${userUid} has no ${currency} wallet`);
      case 'insufficient-balance':
        this.logger.warn(`User ${userUid} cannot spend ${amount} ${currency}: balance too low`);
        throw new UnprocessableEntityException('Insufficient wallet balance');
    }
  }
}
