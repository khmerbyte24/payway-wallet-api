import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { CURRENCIES, type Currency } from '../../payway/payway.types.js';

const MAX_AMOUNT = 999_999_999;
const MAX_PAGE_SIZE = 100;

export class WalletParamsDto {
  @ApiProperty({ format: 'uuid', example: '01935283-8939-788d-860a-1b7222b0596f' })
  @IsUUID()
  user_uid!: string;
}

export class SpendDto {
  @ApiProperty({ example: 2.5, minimum: 0.01, maximum: MAX_AMOUNT })
  @IsNumber()
  @Min(0.01)
  @Max(MAX_AMOUNT)
  amount!: number;

  @ApiProperty({ enum: CURRENCIES, example: 'USD' })
  @IsIn(CURRENCIES)
  currency!: Currency;

  @ApiProperty({
    example: 'PURCHASE-1001',
    maxLength: 64,
    description:
      'Unique ID of this purchase: letters, digits and _ . : - only. Sending it again in the same currency never charges twice.',
  })
  // Plain ASCII only: PostgreSQL would store some distinct Unicode strings as
  // the same text, and the second purchase would then look already paid.
  @Matches(/^[\w.:-]{1,64}$/, {
    message: 'reference must be 1-64 letters, digits or the characters _ . : -',
  })
  reference!: string;
}

export class EntriesQueryDto {
  @ApiProperty({ enum: CURRENCIES, example: 'USD' })
  @IsIn(CURRENCIES)
  currency!: Currency;

  @ApiProperty({ required: false, default: 20, minimum: 1, maximum: MAX_PAGE_SIZE, example: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit: number = 20;

  @ApiProperty({
    required: false,
    example: '42',
    description: 'id of the last entry on the previous page',
  })
  @IsOptional()
  @Matches(/^\d{1,18}$/, { message: 'before must be an entry ID' })
  before?: string;
}
