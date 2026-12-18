import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { BakongUnavailableError } from '../bakong/bakong.errors.js';
import { PaywayRejectedError, PaywayUnavailableError } from '../payway/payway.errors.js';
import type { ErrorResponse } from './dto/error-response.dto.js';

interface ApiError {
  status: number;
  code: string;
  message: string;
}

/**
 * Turns every error into { statusCode, error, message }. error is a stable
 * code that clients may branch on, message is for people.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, code, message } = this.describe(exception);
    const body: ErrorResponse = { statusCode: status, error: code, message };
    host.switchToHttp().getResponse<Response>().status(status).json(body);
  }

  private describe(exception: unknown): ApiError {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return { status, code: readCode(exception), message: readMessage(exception) };
    }
    if (exception instanceof PaywayRejectedError) {
      this.logger.warn(`${exception.message} (trace ${exception.traceId ?? 'none'})`);
      return {
        status: HttpStatus.BAD_GATEWAY,
        code: `PAYWAY_${exception.paywayCode}`,
        message: exception.paywayMessage,
      };
    }
    if (exception instanceof PaywayUnavailableError) {
      this.logger.error(exception.message, describeCause(exception.cause));
      return {
        status: HttpStatus.BAD_GATEWAY,
        code: 'PAYWAY_UNAVAILABLE',
        message: 'PayWay is unavailable, please try again',
      };
    }
    if (exception instanceof BakongUnavailableError) {
      this.logger.error(exception.message, describeCause(exception.cause));
      return {
        status: HttpStatus.BAD_GATEWAY,
        code: 'BAKONG_UNAVAILABLE',
        message: 'Bakong is unavailable, please try again',
      };
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
    };
  }
}

/** Exceptions may carry their own code, when clients must tell them apart. */
function readCode(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'object' && 'code' in response) return String(response.code);
  return HttpStatus[exception.getStatus()] ?? 'ERROR';
}

function readMessage(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'object' && 'message' in response) {
    // ValidationPipe reports one message per invalid field.
    const { message } = response;
    return Array.isArray(message) ? message.join('; ') : String(message);
  }
  return exception.message;
}

function describeCause(cause: unknown): string | undefined {
  return cause instanceof Error ? cause.stack : undefined;
}
