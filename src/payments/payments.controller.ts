import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Access } from '../auth/access.decorator.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { CreatedPaymentDto, PaymentDto } from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('PAYMENT')
@Access('server')
@Controller('payment')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('qr')
  @ApiOperation({ summary: 'Create a payment and its ABA KHQR, WeChat or Alipay QR code' })
  @ApiResponseOf(CreatedPaymentDto, { status: HttpStatus.CREATED })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'PayWay refused or is unavailable' })
  async create(@Body() dto: CreatePaymentDto): Promise<ResponseDto<CreatedPaymentDto>> {
    return new ResponseDto(CreatedPaymentDto.fromCreated(await this.payments.create(dto)));
  }

  @Get(':tran_id')
  @Access('admin')
  @ApiOperation({ summary: 'Get the stored payment without contacting PayWay' })
  @ApiResponseOf(PaymentDto)
  @ApiNotFoundResponse({ type: ErrorResponse })
  async findOne(@Param('tran_id') tranId: string): Promise<ResponseDto<PaymentDto>> {
    return new ResponseDto(PaymentDto.from(await this.payments.get(tranId)));
  }

  @Post(':tran_id/check')
  @Access('admin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Update the payment with its current PayWay status' })
  @ApiResponseOf(PaymentDto)
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiBadGatewayResponse({ type: ErrorResponse })
  async check(@Param('tran_id') tranId: string): Promise<ResponseDto<PaymentDto>> {
    return new ResponseDto(PaymentDto.from(await this.payments.refresh(tranId)));
  }

  @Post(':tran_id/close')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a pending payment so that its QR can no longer be paid' })
  @ApiResponseOf(PaymentDto)
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'The payment is no longer pending' })
  @ApiBadGatewayResponse({ type: ErrorResponse })
  async close(@Param('tran_id') tranId: string): Promise<ResponseDto<PaymentDto>> {
    return new ResponseDto(PaymentDto.from(await this.payments.close(tranId)));
  }
}
