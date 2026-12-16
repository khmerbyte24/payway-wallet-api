import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Access, type AuthenticatedRequest } from '../auth/access.decorator.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import { CreateRefundDto, RefundDto, RefundResponse, RefundsResponse } from './dto/refund.dto.js';
import { RefundsService } from './refunds.service.js';

@ApiTags('refunds')
@Access('admin')
@Controller('payments/:tranId/refunds')
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post()
  @ApiOperation({
    summary: 'Refund all or part of a payment, up to 30 days after it was created',
    description:
      'For a top-up, the money is taken out of the wallet first. Check data.status: 201 only means that the refund was recorded.',
  })
  @ApiCreatedResponse({ type: RefundResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Cannot be refunded (now)' })
  @ApiUnprocessableEntityResponse({ type: ErrorResponse, description: 'Wallet balance too low' })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'Nothing was refunded' })
  @ApiServiceUnavailableResponse({ type: ErrorResponse, description: 'RSA key not set' })
  async create(
    @Param('tranId') tranId: string,
    @Body() dto: CreateRefundDto,
    @Req() { user }: AuthenticatedRequest,
  ): Promise<RefundResponse> {
    const refund = await this.refunds.create(tranId, dto, user?.id ?? null);
    return { success: true, data: RefundDto.from(refund) };
  }

  @Get()
  @ApiOperation({ summary: 'List the refunds of a payment, oldest first' })
  @ApiOkResponse({ type: RefundsResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async list(@Param('tranId') tranId: string): Promise<RefundsResponse> {
    const refunds = await this.refunds.list(tranId);
    return { success: true, data: refunds.map((refund) => RefundDto.from(refund)) };
  }
}
