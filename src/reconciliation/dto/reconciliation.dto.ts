import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  ISSUE_TYPES,
  RUN_STATUSES,
  type IssueType,
  type RunStatus,
} from '../reconciliation.entities.js';

export class ResolveIssueDto {
  @ApiProperty({ example: 'Charged the wallet 4 USD, reference PORTAL-REFUND-1' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;

  @ApiProperty({ description: 'The detail of the issue as you read it, to prove it has not changed' })
  @IsString()
  @IsNotEmpty()
  detail!: string;
}

export class IssuesQueryDto {
  @ApiProperty({ required: false, default: false })
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeResolved: boolean = false;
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
  reportDate!: string;

  @ApiProperty({ enum: RUN_STATUSES })
  status!: RunStatus;

  @ApiProperty({ type: [DayTotalsDto], description: 'Days without paid payments are left out' })
  days!: DayTotalsDto[];

  @ApiProperty({ description: 'Paid payments we had missed, now APPROVED and credited' })
  recovered!: number;

  @ApiProperty({ description: 'Issues that were new or had changed' })
  newIssues!: number;

  @ApiProperty()
  attempts!: number;

  @ApiProperty({ type: String, nullable: true })
  error!: string | null;

  @ApiProperty()
  startedAt!: Date;

  @ApiProperty({ type: Date, nullable: true })
  finishedAt!: Date | null;
}

export class IssueDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ISSUE_TYPES })
  type!: IssueType;

  @ApiProperty({ description: 'PayWay tran_id, or the wallet ID for LEDGER_MISMATCH' })
  subject!: string;

  @ApiProperty({ example: 'PayWay refunded 4, this API refunded 0 (wallet 5f0c…)' })
  detail!: string;

  @ApiProperty()
  firstSeenAt!: Date;

  @ApiProperty()
  lastSeenAt!: Date;

  @ApiProperty({ type: Date, nullable: true })
  resolvedAt!: Date | null;

  @ApiProperty({ type: String, nullable: true, description: 'Admin user ID, null for the API key' })
  resolvedBy!: string | null;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}

export class RunsResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: [RunDto] })
  data!: RunDto[];
}

export class IssuesResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: [IssueDto] })
  data!: IssueDto[];
}

export class IssueResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: IssueDto })
  data!: IssueDto;
}
