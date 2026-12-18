import {
  applyDecorators,
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiSecurity, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import type { User } from './user.model.js';

export const API_KEY_HEADER = 'x-api-key';
export const ACCESS_LEVEL = 'accessLevel';

/**
 * public: anyone.
 * user: a signed-in user, acting on their own data only.
 * admin: a signed-in admin, or the API key.
 * server: the API key only. Routes without @Access() get this level.
 */
export type AccessLevel = 'public' | 'user' | 'admin' | 'server';

export interface AuthenticatedRequest extends Request {
  user?: User;
  token?: string;
}

export function Access(level: AccessLevel) {
  const docs = {
    public: [],
    user: [ApiBearerAuth()],
    admin: [ApiBearerAuth(), ApiSecurity(API_KEY_HEADER), ApiForbiddenResponse({ type: ErrorResponse })],
    server: [ApiSecurity(API_KEY_HEADER)],
  }[level];
  const unauthorized =
    level === 'public' ? [] : [ApiUnauthorizedResponse({ type: ErrorResponse })];
  return applyDecorators(SetMetadata(ACCESS_LEVEL, level), ...docs, ...unauthorized);
}

/** The signed-in user. Only use it on routes with @Access('user'). */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext): User => {
  const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!user) throw new Error("@CurrentUser() needs @Access('user') on the route");
  return user;
});
