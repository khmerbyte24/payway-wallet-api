import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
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
import { Access } from '../auth/access.decorator.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import {
  CreatedPaymentDto,
  CreatedPaymentResponse,
  PaymentDto,
  PaymentResponse,
} from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('payments')
@Access('server')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('qr')
  @ApiOperation({ summary: 'Create a payment and its ABA KHQR, WeChat or Alipay QR code' })
  @ApiCreatedResponse({ type: CreatedPaymentResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'PayWay refused or is unavailable' })
  async create(@Body() dto: CreatePaymentDto): Promise<CreatedPaymentResponse> {
    const created = await this.payments.create(dto);
    return { success: true, data: CreatedPaymentDto.fromCreated(created) };
  }

  @Get(':tranId')
  @Access('admin')
  @ApiOperation({ summary: 'Get the stored payment without contacting PayWay' })
  @ApiOkResponse({ type: PaymentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async get(@Param('tranId') tranId: string): Promise<PaymentResponse> {
    return { success: true, data: PaymentDto.from(await this.payments.get(tranId)) };
  }

  @Post(':tranId/check')
  @Access('admin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Update the payment with its current PayWay status' })
  @ApiOkResponse({ type: PaymentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiBadGatewayResponse({ type: ErrorResponse })
  async check(@Param('tranId') tranId: string): Promise<PaymentResponse> {
    return { success: true, data: PaymentDto.from(await this.payments.refresh(tranId)) };
  }

  @Post(':tranId/close')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a pending payment so that its QR can no longer be paid' })
  @ApiOkResponse({ type: PaymentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'The payment is no longer pending' })
  @ApiBadGatewayResponse({ type: ErrorResponse })
  async close(@Param('tranId') tranId: string): Promise<PaymentResponse> {
    return { success: true, data: PaymentDto.from(await this.payments.close(tranId)) };
  }
}
