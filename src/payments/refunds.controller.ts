import { Body, Controller, Get, HttpStatus, Param, Post, Req } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Access, type AuthenticatedRequest } from '../auth/access.decorator.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { CreateRefundDto, RefundDto } from './dto/refund.dto.js';
import { RefundsService } from './refunds.service.js';

@ApiTags('REFUND')
@Access('admin')
@Controller('payment/:tran_id/refunds')
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post()
  @ApiOperation({
    summary: 'Refund all or part of a payment, up to 30 days after it was created',
    description:
      'For a top-up, the money is taken out of the wallet first. Check data.status: 201 only means that the refund was recorded.',
  })
  @ApiResponseOf(RefundDto, { status: HttpStatus.CREATED })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Cannot be refunded (now)' })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse, description: 'Wallet balance too low' })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'Nothing was refunded' })
  @ApiServiceUnavailableResponse({ type: ErrorResponse, description: 'RSA key not set' })
  async create(
    @Param('tran_id') tranId: string,
    @Body() dto: CreateRefundDto,
    @Req() { user }: AuthenticatedRequest,
  ): Promise<ResponseDto<RefundDto>> {
    const refund = await this.refunds.create(tranId, dto, user?.uid ?? null);
    return new ResponseDto(RefundDto.from(refund));
  }

  @Get()
  @ApiOperation({ summary: 'List the refunds of a payment, oldest first' })
  @ApiResponseOf(RefundDto, { isArray: true })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async list(@Param('tran_id') tranId: string): Promise<ResponseDto<RefundDto[]>> {
    const refunds = await this.refunds.list(tranId);
    return new ResponseDto(refunds.map((refund) => RefundDto.from(refund)));
  }
}
