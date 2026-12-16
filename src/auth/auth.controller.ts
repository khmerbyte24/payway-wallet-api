import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ErrorResponse } from '../common/error-response.dto.js';
import { Access, CurrentUser, type AuthenticatedRequest } from './access.decorator.js';
import { AccountService } from './account.service.js';
import { AuthService } from './auth.service.js';
import { SignedInDto, SignedInResponse, UserDto, UserResponse } from './dto/auth-response.dto.js';
import {
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/credentials.dto.js';
import { User } from './user.entity.js';

/** Per client IP. Not lower, because phones on one mobile network often share an IP. */
const ATTEMPT_LIMIT = { default: { limit: 20, ttl: 60_000 } };

const CODE_SENT = { schema: { example: { success: true } } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly accounts: AccountService,
  ) {}

  @Post('register')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(202)
  @ApiOperation({
    summary: 'Create an account and email a code',
    description:
      'Then call verify-email. The answer is the same when the email already has an account; its owner is told by email.',
  })
  @ApiAcceptedResponse(CODE_SENT)
  @ApiBadRequestResponse({ type: ErrorResponse })
  async register(@Body() { email, password }: RegisterDto): Promise<{ success: true }> {
    await this.accounts.register(email, password);
    return { success: true };
  }

  @Post('verify-email')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm the email with the code, and log in' })
  @ApiOkResponse({ type: SignedInResponse })
  @ApiBadRequestResponse({ type: ErrorResponse, description: 'Wrong or expired code' })
  @ApiUnauthorizedResponse({ type: ErrorResponse, description: 'Wrong email or password' })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<SignedInResponse> {
    const signedIn = await this.accounts.verifyEmail(dto.email, dto.password, dto.code);
    return { success: true, data: SignedInDto.from(signedIn) };
  }

  @Post('login')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(200)
  @ApiOperation({ summary: 'Log in and get a token for 7 days' })
  @ApiOkResponse({ type: SignedInResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse, description: 'Wrong email or password' })
  @ApiForbiddenResponse({
    type: ErrorResponse,
    description: 'EMAIL_NOT_VERIFIED: a new code was emailed, call verify-email',
  })
  async login(@Body() { email, password }: LoginDto): Promise<SignedInResponse> {
    return { success: true, data: SignedInDto.from(await this.auth.login(email, password)) };
  }

  @Post('forgot-password')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(202)
  @ApiOperation({
    summary: 'Email a code to set a new password',
    description: 'The answer is the same when the email has no account.',
  })
  @ApiAcceptedResponse(CODE_SENT)
  forgotPassword(@Body() { email }: EmailDto): { success: true } {
    this.accounts.forgotPassword(email);
    return { success: true };
  }

  @Post('reset-password')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a new password with the code, and sign out every device' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorResponse, description: 'Wrong or expired code' })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.accounts.resetPassword(dto.email, dto.code, dto.password);
  }

  @Post('logout')
  @Access('user')
  @HttpCode(204)
  @ApiOperation({ summary: 'Make the current token stop working' })
  @ApiNoContentResponse()
  async logout(@Req() request: AuthenticatedRequest): Promise<void> {
    await this.auth.logout(request.token!);
  }

  @Get('me')
  @Access('user')
  @ApiOperation({ summary: 'Get the signed-in user' })
  @ApiOkResponse({ type: UserResponse })
  me(@CurrentUser() user: User): UserResponse {
    return { success: true, data: UserDto.from(user) };
  }
}
