import { createHash, timingSafeEqual } from 'node:crypto';
import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Env } from '../config/env.js';
import {
  ACCESS_LEVEL,
  API_KEY_HEADER,
  type AccessLevel,
  type AuthenticatedRequest,
} from './access.decorator.js';
import { AuthService } from './auth.service.js';
import type { User } from './user.entity.js';

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly env: Env,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const level =
      this.reflector.getAllAndOverride<AccessLevel | undefined>(ACCESS_LEVEL, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'server';
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (level === 'public') return true;
    if (level === 'server') {
      if (this.hasApiKey(request)) return true;
      throw new UnauthorizedException(`Missing or invalid ${API_KEY_HEADER} header`);
    }
    if (level === 'admin' && this.hasApiKey(request)) return true;

    const user = await this.signIn(request);
    if (level === 'admin' && user.role !== 'ADMIN') {
      throw new ForbiddenException('Only admins can do this');
    }
    return true;
  }

  private hasApiKey(request: AuthenticatedRequest): boolean {
    const provided = request.header(API_KEY_HEADER);
    return provided !== undefined && isSameSecret(provided, this.env.API_KEY);
  }

  /** Puts the user of a valid "Authorization: Bearer" token on the request. */
  private async signIn(request: AuthenticatedRequest): Promise<User> {
    const token = /^Bearer (\S+)$/i.exec(request.header('authorization') ?? '')?.[1];
    const user = token ? await this.auth.findUserByToken(token) : null;
    if (!token || !user) throw new UnauthorizedException('Please log in');
    request.user = user;
    request.token = token;
    return user;
  }
}

/** Hashing first gives timingSafeEqual the equal lengths it needs. */
function isSameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
