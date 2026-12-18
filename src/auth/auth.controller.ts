import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { Access, CurrentUser, type AuthenticatedRequest } from './access.decorator.js';
import { AccountService } from './account.service.js';
import { AuthService } from './auth.service.js';
import { SignedInDto, UserDto } from './dto/auth-response.dto.js';
import {
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/credentials.dto.js';
import type { User } from './user.model.js';

/** Per client IP. Not lower, because phones on one mobile network often share an IP. */
const ATTEMPT_LIMIT = { default: { limit: 20, ttl: 60_000 } };

@ApiTags('AUTH')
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
  @ApiResponseOf(null, { status: HttpStatus.ACCEPTED })
  @ApiBadRequestResponse({ type: ErrorResponse })
  async register(@Body() { email, password }: RegisterDto): Promise<ResponseDto> {
    await this.accounts.register(email, password);
    return new ResponseDto();
  }

  @Post('verify-email')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm the email with the code, and log in' })
  @ApiResponseOf(SignedInDto)
  @ApiBadRequestResponse({ type: ErrorResponse, description: 'Wrong or expired code' })
  @ApiUnauthorizedResponse({ type: ErrorResponse, description: 'Wrong email or password' })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<ResponseDto<SignedInDto>> {
    const signedIn = await this.accounts.verifyEmail(dto.email, dto.password, dto.code);
    return new ResponseDto(SignedInDto.from(signedIn));
  }

  @Post('login')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(200)
  @ApiOperation({ summary: 'Log in and get a token for 7 days' })
  @ApiResponseOf(SignedInDto)
  @ApiUnauthorizedResponse({ type: ErrorResponse, description: 'Wrong email or password' })
  @ApiForbiddenResponse({
    type: ErrorResponse,
    description: 'EMAIL_NOT_VERIFIED: a new code was emailed, call verify-email',
  })
  async login(@Body() { email, password }: LoginDto): Promise<ResponseDto<SignedInDto>> {
    return new ResponseDto(SignedInDto.from(await this.auth.login(email, password)));
  }

  @Post('forgot-password')
  @Access('public')
  @Throttle(ATTEMPT_LIMIT)
  @HttpCode(202)
  @ApiOperation({
    summary: 'Email a code to set a new password',
    description: 'The answer is the same when the email has no account.',
  })
  @ApiResponseOf(null, { status: HttpStatus.ACCEPTED })
  forgotPassword(@Body() { email }: EmailDto): ResponseDto {
    this.accounts.forgotPassword(email);
    return new ResponseDto();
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
  @ApiResponseOf(UserDto)
  me(@CurrentUser() user: User): ResponseDto<UserDto> {
    return new ResponseDto(UserDto.from(user));
  }
}
