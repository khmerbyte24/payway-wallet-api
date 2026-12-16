import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { hasValidDecimals, isSameAmount, MAX_DECIMALS } from '../common/money.js';
import type { EntriesQueryDto, SpendDto } from './dto/wallet-request.dto.js';
import type { WalletEntry } from './wallet-entry.entity.js';
import type { Wallet } from './wallet.entity.js';
import { WalletsRepository } from './wallets.repository.js';

@Injectable()
export class WalletsService {
  constructor(private readonly wallets: WalletsRepository) {}

  getWallets(userId: string): Promise<Wallet[]> {
    return this.wallets.findByUser(userId);
  }

  getEntries(userId: string, query: EntriesQueryDto): Promise<WalletEntry[]> {
    return this.wallets.findEntries(userId, query.currency, query.limit, query.before);
  }

  async spend(userId: string, dto: SpendDto): Promise<WalletEntry> {
    const { amount, currency, reference } = dto;
    if (!hasValidDecimals(amount, currency)) {
      throw new BadRequestException(
        `${currency} amounts allow at most ${MAX_DECIMALS[currency]} decimal places`,
      );
    }

    const result = await this.wallets.spend(userId, currency, amount, reference);
    switch (result.outcome) {
      case 'spent':
        return result.entry;
      case 'already-spent':
        if (!isSameAmount(result.entry.amount, -amount)) {
          throw new ConflictException(`Reference ${reference} was used for a different amount`);
        }
        return result.entry;
      case 'no-wallet':
        throw new NotFoundException(`User ${userId} has no ${currency} wallet`);
      case 'insufficient-balance':
        throw new UnprocessableEntityException('Insufficient wallet balance');
    }
  }
}
