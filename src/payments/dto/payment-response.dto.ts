import { ApiProperty } from '@nestjs/swagger';
import { CURRENCIES, type Currency } from '../../payway/payway.types.js';
import { PAYMENT_OPTIONS, type PaymentOption } from '../payment-options.js';
import { PAYMENT_STATUSES, type Payment, type PaymentStatus } from '../payment.model.js';
import type { CreatedPayment } from '../payments.service.js';

export class PaymentDto {
  @ApiProperty({ example: 'MJ8K2L0A1B2C3D4E5F60', description: 'PayWay transaction ID' })
  tran_id!: string;

  @ApiProperty({ example: 'ORDER-1001' })
  order_id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '01935283-8939-788d-860a-1b7222b0596f',
    description: 'Set when this is a wallet top-up',
  })
  wallet_uid!: string | null;

  @ApiProperty({ example: 1.5 })
  amount!: number;

  @ApiProperty({ enum: CURRENCIES, example: 'USD' })
  currency!: Currency;

  @ApiProperty({ enum: PAYMENT_OPTIONS, example: 'abapay_khqr' })
  payment_option!: PaymentOption;

  @ApiProperty({
    enum: PAYMENT_STATUSES,
    example: 'PENDING',
    description: 'Release goods only on APPROVED. FAILED: no QR was issued. EXPIRED: not paid in time.',
  })
  status!: PaymentStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '00020101021230510016abaakhppxxx@abaa...',
    description: 'Content to render as a QR code',
  })
  qr_string!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'abamobilebank://ababank.com?type=payway&qrcode=...',
    description: 'Opens the ABA Mobile app',
  })
  deeplink!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '753786' })
  approval_code!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'For bakong_khqr: the Bakong transaction that paid it',
  })
  bakong_hash!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 1.5 })
  paid_amount!: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'USD' })
  paid_currency!: string | null;

  @ApiProperty({ example: 0 })
  refunded_amount!: number;

  @ApiProperty({ example: '2026-12-18T09:15:00.000Z' })
  expires_at!: Date;

  @ApiProperty({ example: '2026-12-18T09:00:00.000Z' })
  created_at!: Date;

  @ApiProperty({ example: '2026-12-18T09:00:00.000Z' })
  updated_at!: Date;

  static from(payment: Payment): PaymentDto {
    const { last_checked_at: _checked, qr_md5: _md5, ...visible } = payment;
    return visible;
  }
}

export class CreatedPaymentDto extends PaymentDto {
  @ApiProperty({
    example: 'data:image/png;base64,iVBORw0KGgo...',
    description: 'Ready-made QR image. Returned only once; it is not stored.',
  })
  qr_image!: string;

  @ApiProperty({ type: String, nullable: true, example: 'https://apps.apple.com/...' })
  app_store_url!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'https://play.google.com/...' })
  play_store_url!: string | null;

  static fromCreated({ payment, qr }: CreatedPayment): CreatedPaymentDto {
    return {
      ...PaymentDto.from(payment),
      qr_image: qr.qrImage,
      app_store_url: qr.appStoreUrl,
      play_store_url: qr.playStoreUrl,
    };
  }
}
