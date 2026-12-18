import { applyDecorators, HttpStatus, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiProperty, ApiResponse, getSchemaPath } from '@nestjs/swagger';

/** What every successful request answers: { isSuccess, data, message }. */
export class ResponseDto<T = undefined> {
  @ApiProperty({ example: true })
  isSuccess: boolean;

  data?: T;

  @ApiProperty({ required: false })
  message?: string;

  constructor(data?: T, isSuccess = true, message?: string) {
    this.isSuccess = isSuccess;
    if (data !== undefined) this.data = data;
    if (message !== undefined) this.message = message;
  }
}

interface ApiResponseOptions {
  status?: HttpStatus;
  isArray?: boolean;
  description?: string;
}

/**
 * Documents a ResponseDto whose data is the given model, or that has no data
 * when the model is null. Swagger cannot read the generic parameter by itself.
 */
export function ApiResponseOf(model: Type<unknown> | null, options: ApiResponseOptions = {}) {
  const { status = HttpStatus.OK, isArray = false, description } = options;
  const envelope = { $ref: getSchemaPath(ResponseDto) };
  if (model === null) {
    return applyDecorators(
      ApiExtraModels(ResponseDto),
      ApiResponse({ status, description, schema: envelope }),
    );
  }
  const item = { $ref: getSchemaPath(model) };
  const data = isArray ? { type: 'array', items: item } : item;
  return applyDecorators(
    ApiExtraModels(ResponseDto, model),
    ApiResponse({ status, description, schema: { allOf: [envelope, { properties: { data } }] } }),
  );
}
