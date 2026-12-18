import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, IsNumber, Max, Min } from 'class-validator';
import { CURRENCIES, type Currency } from '../../payway/payway.types.js';
import { PAYMENT_OPTIONS, type PaymentOption } from '../payment-options.js';

const MAX_AMOUNT = 999_999_999;
const ONE_DAY_IN_MINUTES = 1440;

export class CreateTopUpDto {
  @ApiProperty({
    example: 1.5,
    maximum: MAX_AMOUNT,
    description: 'USD: at least 0.01, up to 2 decimals. KHR: at least 100, whole numbers only.',
  })
  @IsNumber()
  @Max(MAX_AMOUNT)
  amount!: number;

  @ApiProperty({ enum: CURRENCIES, example: 'USD' })
  @IsIn(CURRENCIES)
  currency!: Currency;

  @ApiProperty({
    enum: PAYMENT_OPTIONS,
    default: 'abapay_khqr',
    example: 'abapay_khqr',
    required: false,
    description:
      'abapay_khqr and wechat/alipay go through PayWay; bakong_khqr is a KHQR paid straight into our Bakong account. wechat and alipay only support USD.',
  })
  @IsIn(PAYMENT_OPTIONS)
  payment_option: PaymentOption = 'abapay_khqr';

  // Capped at one day: PayWay's status check only covers the last 7 days.
  @ApiProperty({
    default: 15,
    example: 15,
    minimum: 3,
    maximum: ONE_DAY_IN_MINUTES,
    required: false,
    description: 'Minutes until the QR expires',
  })
  @IsInt()
  @Min(3)
  @Max(ONE_DAY_IN_MINUTES)
  lifetime_minutes: number = 15;
}

const ONE_HOUR_IN_MINUTES = 60;

/** What a user may ask for themselves. */
export class CreateMyTopUpDto extends CreateTopUpDto {
  @ApiProperty({
    default: 15,
    example: 15,
    minimum: 3,
    maximum: ONE_HOUR_IN_MINUTES,
    required: false,
    description: 'Minutes until the QR expires',
  })
  @Max(ONE_HOUR_IN_MINUTES)
  override lifetime_minutes: number = 15;
}
