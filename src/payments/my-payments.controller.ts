import { Body, Controller, Get, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Access, CurrentUser } from '../auth/access.decorator.js';
import type { User } from '../auth/user.model.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { CreateMyTopUpDto } from './dto/create-top-up.dto.js';
import { CreatedPaymentDto, PaymentDto } from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

/** The user always comes from the token, never from the request. */
@ApiTags('ME')
@Access('user')
@Controller('me')
export class MyPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('top-ups')
  // Per IP, and phones on one mobile network often share an IP.
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Create a QR that tops up my wallet',
    description: 'The balance changes only after PayWay confirms the payment.',
  })
  @ApiResponseOf(CreatedPaymentDto, { status: HttpStatus.CREATED })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Too many unpaid top-ups' })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'PayWay refused or is unavailable' })
  async topUp(
    @CurrentUser() user: User,
    @Body() dto: CreateMyTopUpDto,
  ): Promise<ResponseDto<CreatedPaymentDto>> {
    const created = await this.payments.createTopUp(user.uid, dto);
    return new ResponseDto(CreatedPaymentDto.fromCreated(created));
  }

  @Get('payments/:tran_id')
  @ApiOperation({ summary: 'Get one of my top-ups, for example to see whether it was paid' })
  @ApiResponseOf(PaymentDto)
  @ApiNotFoundResponse({ type: ErrorResponse })
  async findOne(
    @CurrentUser() user: User,
    @Param('tran_id') tranId: string,
  ): Promise<ResponseDto<PaymentDto>> {
    return new ResponseDto(PaymentDto.from(await this.payments.getOwned(tranId, user.uid)));
  }
}
