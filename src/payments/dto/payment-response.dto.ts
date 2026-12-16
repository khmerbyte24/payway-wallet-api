import { ApiProperty } from '@nestjs/swagger';
import {
  CURRENCIES,
  PAYMENT_OPTIONS,
  type Currency,
  type PaymentOption,
} from '../../payway/payway.types.js';
import { PAYMENT_STATUSES, type Payment, type PaymentStatus } from '../payment.entity.js';
import type { CreatedPayment } from '../payments.service.js';

export class PaymentDto {
  @ApiProperty({ example: 'MJ8K2L0A1B2C3D4E5F60', description: 'PayWay transaction ID' })
  tranId!: string;

  @ApiProperty({ example: 'ORDER-1001' })
  orderId!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Set when this is a wallet top-up' })
  walletId!: string | null;

  @ApiProperty({ example: 1.5 })
  amount!: number;

  @ApiProperty({ enum: CURRENCIES })
  currency!: Currency;

  @ApiProperty({ enum: PAYMENT_OPTIONS })
  paymentOption!: PaymentOption;

  @ApiProperty({
    enum: PAYMENT_STATUSES,
    description: 'Release goods only on APPROVED. FAILED: no QR was issued. EXPIRED: not paid in time.',
  })
  status!: PaymentStatus;

  @ApiProperty({ type: String, nullable: true, description: 'Content to render as a QR code' })
  qrString!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Opens the ABA Mobile app' })
  deeplink!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '753786' })
  approvalCode!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 1.5 })
  paidAmount!: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'USD' })
  paidCurrency!: string | null;

  @ApiProperty({ example: 0 })
  refundedAmount!: number;

  @ApiProperty()
  expiresAt!: Date;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  static from(payment: Payment): PaymentDto {
    const { lastCheckedAt: _internal, ...visible } = payment;
    return visible;
  }
}

export class CreatedPaymentDto extends PaymentDto {
  @ApiProperty({
    example: 'data:image/png;base64,iVBORw0KGgo...',
    description: 'Ready-made QR image. Returned only once; it is not stored.',
  })
  qrImage!: string;

  @ApiProperty({ type: String, nullable: true })
  appStoreUrl!: string | null;

  @ApiProperty({ type: String, nullable: true })
  playStoreUrl!: string | null;

  static fromCreated({ payment, qr }: CreatedPayment): CreatedPaymentDto {
    return {
      ...PaymentDto.from(payment),
      qrImage: qr.qrImage,
      appStoreUrl: qr.appStoreUrl,
      playStoreUrl: qr.playStoreUrl,
    };
  }
}

export class PaymentResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: PaymentDto })
  data!: PaymentDto;
}

export class CreatedPaymentResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: CreatedPaymentDto })
  data!: CreatedPaymentDto;
}
