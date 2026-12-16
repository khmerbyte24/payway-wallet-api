import { ApiProperty } from '@nestjs/swagger';

export class ErrorDetail {
  @ApiProperty({ example: 'BAD_REQUEST' })
  code!: string;

  @ApiProperty({ example: 'amount must be at least 0.01 USD' })
  message!: string;
}

export class ErrorResponse {
  @ApiProperty({ example: false })
  success!: boolean;

  @ApiProperty({ type: ErrorDetail })
  error!: ErrorDetail;
}
