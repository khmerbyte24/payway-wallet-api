import { Body, Controller, HttpStatus, Param, Post } from '@nestjs/common';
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
import { WalletParamsDto } from '../wallets/dto/wallet-request.dto.js';
import { CreateTopUpDto } from './dto/create-top-up.dto.js';
import { CreatedPaymentDto } from './dto/payment-response.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('WALLET')
@Access('server')
@Controller('wallet/:user_uid/top-ups')
export class TopUpsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @ApiOperation({
    summary: "Create a QR that tops up a user's wallet",
    description: 'The balance changes only after PayWay confirms the payment.',
  })
  @ApiResponseOf(CreatedPaymentDto, { status: HttpStatus.CREATED })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'No such user' })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Too many unpaid top-ups' })
  @ApiBadGatewayResponse({ type: ErrorResponse, description: 'PayWay refused or is unavailable' })
  async create(
    @Param() { user_uid }: WalletParamsDto,
    @Body() dto: CreateTopUpDto,
  ): Promise<ResponseDto<CreatedPaymentDto>> {
    const created = await this.payments.createTopUp(user_uid, dto);
    return new ResponseDto(CreatedPaymentDto.fromCreated(created));
  }
}
