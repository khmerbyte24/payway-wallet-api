import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CreateTopUpDto } from './create-top-up.dto.js';

export class CreatePaymentDto extends CreateTopUpDto {
  @ApiProperty({ example: 'ORDER-1001', maxLength: 64, description: 'Order ID in your system' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  order_id!: string;
}
