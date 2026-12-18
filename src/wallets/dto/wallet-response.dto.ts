import { ApiProperty } from '@nestjs/swagger';
import { CURRENCIES, type Currency } from '../../payway/payway.types.js';
import { ENTRY_TYPES, type EntryType, type WalletEntry } from '../wallet-entry.model.js';
import type { Wallet } from '../wallet.model.js';

export class WalletDto {
  @ApiProperty({ enum: CURRENCIES, example: 'USD' })
  currency!: Currency;

  @ApiProperty({ example: 7.5 })
  balance!: number;

  static from({ currency, balance }: Wallet): WalletDto {
    return { currency, balance };
  }
}

export class WalletEntryDto {
  @ApiProperty({ example: '42', description: 'Also the cursor for the next page' })
  id!: string;

  @ApiProperty({ enum: ENTRY_TYPES, example: 'SPEND' })
  type!: EntryType;

  @ApiProperty({ example: -2.5, description: 'Positive for money in, negative for money out' })
  amount!: number;

  @ApiProperty({ example: 7.5 })
  balance_after!: number;

  @ApiProperty({
    example: 'PURCHASE-1001',
    description: 'tran_id for TOPUP, yours for SPEND, refund uid for REFUND and REVERSAL',
  })
  reference!: string;

  @ApiProperty({ example: '2026-12-18T09:00:00.000Z' })
  created_at!: Date;

  static from(entry: WalletEntry): WalletEntryDto {
    const { id, type, amount, balance_after, reference, created_at } = entry;
    return { id, type, amount, balance_after, reference, created_at };
  }
}
