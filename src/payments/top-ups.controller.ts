import { Body, Controller, Param, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Access } from '../auth/access.decorator.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import { WalletParamsDto } from '../wallets/dto/wallet-request.dto.js';
import { CreateTopUpDto } from './dto/create-top-up.dto.js';
import { CreatedPaymentDto, CreatedPaymentResponse } from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('wallets')
@Access('server')
@Controller('wallets/:userId/topups')
export class TopUpsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @ApiOperation({
    summary: "Create a QR that tops up a user's wallet",
    description: 'The balance changes only after PayWay confirms the payment.',
  })
  @ApiCreatedResponse({ type: CreatedPaymentResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'No such user' })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Too many unpaid top-ups' })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'PayWay refused or is unavailable' })
  async create(
    @Param() { userId }: WalletParamsDto,
    @Body() dto: CreateTopUpDto,
  ): Promise<CreatedPaymentResponse> {
    const created = await this.payments.createTopUp(userId, dto);
    return { success: true, data: CreatedPaymentDto.fromCreated(created) };
  }
}
