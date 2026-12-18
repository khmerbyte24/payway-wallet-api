import { ApiProperty } from '@nestjs/swagger';

/** What every failed request answers, whatever went wrong. */
export class ErrorResponse {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({
    example: 'BAD_REQUEST',
    description: 'A stable code to branch on, such as EMAIL_NOT_VERIFIED or PAYWAY_PTL02',
  })
  error!: string;

  @ApiProperty({ example: 'amount must be at least 0.01 USD' })
  message!: string;
}
