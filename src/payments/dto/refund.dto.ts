import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { REFUND_STATUSES, type Refund, type RefundStatus } from '../refund.entity.js';

export class CreateRefundDto {
  @ApiProperty({ example: 1.5, description: 'In the currency of the payment. May be partial.' })
  @IsNumber()
  amount!: number;

  @ApiProperty({
    example: 'REFUND-1001',
    description:
      'Unique ID of this refund: letters, digits and _ . : - only. Reuse it when you retry, so that the customer is never refunded twice.',
  })
  @Matches(/^[\w.:-]{1,64}$/, {
    message: 'reference must be 1-64 letters, digits or the characters _ . : -',
  })
  reference!: string;

  @ApiProperty({ required: false, example: 'Wrong item' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class RefundDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'MJ8K2L0A1B2C3D4E5F60' })
  tranId!: string;

  @ApiProperty({ example: 'REFUND-1001' })
  reference!: string;

  @ApiProperty({ example: 1.5 })
  amount!: number;

  @ApiProperty({
    enum: REFUND_STATUSES,
    description:
      'PROCESSING: PayWay gave no clear answer. It is looked up in the background; do not refund again. FAILED: nothing was refunded.',
  })
  status!: RefundStatus;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Admin user ID, null for the API key' })
  requestedBy!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'PTL181' })
  failureCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  failureMessage!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  static from(refund: Refund): RefundDto {
    const { lastCheckedAt: _checked, refundedBefore: _before, ...visible } = refund;
    return visible;
  }
}

export class RefundResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: RefundDto })
  data!: RefundDto;
}

export class RefundsResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: [RefundDto] })
  data!: RefundDto[];
}
