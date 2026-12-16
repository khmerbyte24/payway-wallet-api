import { ApiProperty } from '@nestjs/swagger';
import { CURRENCIES, type Currency } from '../../payway/payway.types.js';
import { ENTRY_TYPES, type EntryType, type WalletEntry } from '../wallet-entry.entity.js';
import type { Wallet } from '../wallet.entity.js';

export class WalletDto {
  @ApiProperty({ enum: CURRENCIES })
  currency!: Currency;

  @ApiProperty({ example: 7.5 })
  balance!: number;

  static from({ currency, balance }: Wallet): WalletDto {
    return { currency, balance };
  }
}

export class WalletEntryDto {
  @ApiProperty({ example: '42' })
  id!: string;

  @ApiProperty({ enum: ENTRY_TYPES })
  type!: EntryType;

  @ApiProperty({ example: -2.5, description: 'Positive for money in, negative for money out' })
  amount!: number;

  @ApiProperty({ example: 7.5 })
  balanceAfter!: number;

  @ApiProperty({ example: 'PURCHASE-1001', description: 'tranId for TOPUP, yours for SPEND, refund ID for REFUND and REVERSAL' })
  reference!: string;

  @ApiProperty()
  createdAt!: Date;

  static from(entry: WalletEntry): WalletEntryDto {
    const { id, type, amount, balanceAfter, reference, createdAt } = entry;
    return { id, type, amount, balanceAfter, reference, createdAt };
  }
}

export class WalletsResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: [WalletDto] })
  data!: WalletDto[];
}

export class WalletEntryResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: WalletEntryDto })
  data!: WalletEntryDto;
}

export class WalletEntriesResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: [WalletEntryDto] })
  data!: WalletEntryDto[];
}
