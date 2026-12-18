import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { REFUND_STATUSES, type Refund, type RefundStatus } from '../refund.model.js';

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
  @ApiProperty({ format: 'uuid', example: '01935283-8939-788d-860a-1b7222b0596f' })
  uid!: string;

  @ApiProperty({ example: 'MJ8K2L0A1B2C3D4E5F60' })
  tran_id!: string;

  @ApiProperty({ example: 'REFUND-1001' })
  reference!: string;

  @ApiProperty({ example: 1.5 })
  amount!: number;

  @ApiProperty({
    enum: REFUND_STATUSES,
    example: 'SUCCEEDED',
    description:
      'PROCESSING: PayWay gave no clear answer. It is looked up in the background; do not refund again. FAILED: nothing was refunded.',
  })
  status!: RefundStatus;

  @ApiProperty({ type: String, nullable: true, example: 'Wrong item' })
  reason!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '01935283-8939-788d-860a-1b7222b0596f',
    description: 'Admin user uid, null for the API key',
  })
  requester_uid!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'PTL181' })
  failure_code!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Refund amount exceeds the balance' })
  failure_message!: string | null;

  @ApiProperty({ example: '2026-12-18T09:00:00.000Z' })
  created_at!: Date;

  @ApiProperty({ example: '2026-12-18T09:00:00.000Z' })
  updated_at!: Date;

  static from(refund: Refund): RefundDto {
    const { last_checked_at: _checked, refunded_before: _before, ...visible } = refund;
    return visible;
  }
}
