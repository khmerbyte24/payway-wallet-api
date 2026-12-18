import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  ISSUE_TYPES,
  RUN_STATUSES,
  type IssueType,
  type RunStatus,
} from '../reconciliation.models.js';

export class ResolveIssueDto {
  @ApiProperty({ example: 'Charged the wallet 4 USD, reference PORTAL-REFUND-1' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;

  @ApiProperty({
    example: 'PayWay refunded 4, this API refunded 0',
    description: 'The detail of the issue as you read it, to prove it has not changed',
  })
  @IsString()
  @IsNotEmpty()
  detail!: string;
}

export class IssuesQueryDto {
  @ApiProperty({ required: false, default: false, example: false })
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  include_resolved: boolean = false;
}

export class SideTotalsDto {
  @ApiProperty({ example: 12 })
  count!: number;

  @ApiProperty({ example: 150.5, description: 'Paid, before refunds' })
  amount!: number;

  @ApiProperty({ example: 4 })
  refunded!: number;
}

export class DayTotalsDto {
  @ApiProperty({ example: '2026-12-15', description: 'Day the payment was created, in Cambodia' })
  date!: string;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({ type: SideTotalsDto })
  payway!: SideTotalsDto;

  @ApiProperty({ type: SideTotalsDto })
  ours!: SideTotalsDto;
}

export class RunDto {
  @ApiProperty({ example: '2026-12-15', description: 'Last day of the 31 days it covers' })
  report_date!: string;

  @ApiProperty({ enum: RUN_STATUSES, example: 'COMPLETED' })
  status!: RunStatus;

  @ApiProperty({ type: [DayTotalsDto], description: 'Days without paid payments are left out' })
  days!: DayTotalsDto[];

  @ApiProperty({ example: 0, description: 'Paid payments we had missed, now APPROVED and credited' })
  recovered!: number;

  @ApiProperty({ example: 1, description: 'Issues that were new or had changed' })
  new_issues!: number;

  @ApiProperty({ example: 1 })
  attempts!: number;

  @ApiProperty({ type: String, nullable: true, example: null })
  error!: string | null;

  @ApiProperty({ example: '2026-12-16T01:00:00.000Z' })
  started_at!: Date;

  @ApiProperty({ type: Date, nullable: true, example: '2026-12-16T01:00:05.000Z' })
  finished_at!: Date | null;
}

export class IssueDto {
  @ApiProperty({ format: 'uuid', example: '01935283-8939-788d-860a-1b7222b0596f' })
  uid!: string;

  @ApiProperty({ enum: ISSUE_TYPES, example: 'REFUND_MISMATCH' })
  type!: IssueType;

  @ApiProperty({
    example: 'MJ8K2L0A1B2C3D4E5F60',
    description: 'PayWay tran_id, or the wallet uid for LEDGER_MISMATCH',
  })
  subject!: string;

  @ApiProperty({ example: 'PayWay refunded 4, this API refunded 0 (wallet 5f0c…)' })
  detail!: string;

  @ApiProperty({ example: '2026-12-16T01:00:03.000Z' })
  first_seen_at!: Date;

  @ApiProperty({ example: '2026-12-17T01:00:03.000Z' })
  last_seen_at!: Date;

  @ApiProperty({ type: Date, nullable: true, example: null })
  resolved_at!: Date | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'Admin user uid, null for the API key',
  })
  resolver_uid!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  note!: string | null;
}
