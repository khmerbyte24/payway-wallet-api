import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Access } from '../auth/access.decorator.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { PaymentsService } from './payments.service.js';

const MAX_TRAN_ID_LENGTH = 20;

@ApiTags('PAYWAY')
@Controller('payway')
export class PaywayCallbackController {
  constructor(private readonly payments: PaymentsService) {}

  /**
   * PayWay documents no signature for this callback, so anyone could forge one.
   * Only tran_id is read, and the status is then fetched from PayWay itself.
   */
  @Post('callback')
  @Access('public')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Payment notification from PayWay',
    description: 'Called by PayWay. The body is not trusted: the status is verified with PayWay.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['tran_id'],
      properties: {
        tran_id: { type: 'string', example: 'MJ8K2L0A1B2C3D4E5F60' },
        apv: { type: 'string', example: '544415' },
        status: { type: 'string', example: '0' },
      },
    },
  })
  @ApiResponseOf(null)
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async callback(@Body() body: Record<string, unknown>): Promise<ResponseDto> {
    await this.payments.refresh(readTranId(body));
    return new ResponseDto();
  }
}

function readTranId(body: Record<string, unknown> | undefined): string {
  const tranId = body?.tran_id;
  if (typeof tranId !== 'string' || tranId === '' || tranId.length > MAX_TRAN_ID_LENGTH) {
    throw new BadRequestException('tran_id is missing or invalid');
  }
  return tranId;
}
