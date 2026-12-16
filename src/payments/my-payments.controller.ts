import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Access, CurrentUser } from '../auth/access.decorator.js';
import { User } from '../auth/user.entity.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import { CreateMyTopUpDto } from './dto/create-top-up.dto.js';
import {
  CreatedPaymentDto,
  CreatedPaymentResponse,
  PaymentDto,
  PaymentResponse,
} from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

/** The user always comes from the token, never from the request. */
@ApiTags('me')
@Access('user')
@Controller('me')
export class MyPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('topups')
  // Per IP, and phones on one mobile network often share an IP.
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Create a QR that tops up my wallet',
    description: 'The balance changes only after PayWay confirms the payment.',
  })
  @ApiCreatedResponse({ type: CreatedPaymentResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Too many unpaid top-ups' })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'PayWay refused or is unavailable' })
  async topUp(
    @CurrentUser() user: User,
    @Body() dto: CreateMyTopUpDto,
  ): Promise<CreatedPaymentResponse> {
    const created = await this.payments.createTopUp(user.id, dto);
    return { success: true, data: CreatedPaymentDto.fromCreated(created) };
  }

  @Get('payments/:tranId')
  @ApiOperation({ summary: 'Get one of my top-ups, for example to see whether it was paid' })
  @ApiOkResponse({ type: PaymentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async get(@CurrentUser() user: User, @Param('tranId') tranId: string): Promise<PaymentResponse> {
    return { success: true, data: PaymentDto.from(await this.payments.getOwned(tranId, user.id)) };
  }
}
