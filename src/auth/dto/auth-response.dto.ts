import { ApiProperty } from '@nestjs/swagger';
import type { SignedIn } from '../auth.service.js';
import { USER_ROLES, type User, type UserRole } from '../user.model.js';

export class UserDto {
  @ApiProperty({ format: 'uuid', example: '01935283-8939-788d-860a-1b7222b0596f' })
  uid!: string;

  @ApiProperty({ example: 'dara@example.com' })
  email!: string;

  @ApiProperty({ enum: USER_ROLES, example: 'USER' })
  role!: UserRole;

  static from({ uid, email, role }: User): UserDto {
    return { uid, email, role };
  }
}

export class SignedInDto {
  @ApiProperty({
    example: 'q3W9c1fJ0mUo8bV2yKx7Lh5sTe4nPa6dRg1ZiQjXwYk',
    description: 'Send it as "Authorization: Bearer <token>". Shown only once.',
  })
  token!: string;

  @ApiProperty({ example: '2026-12-25T09:00:00.000Z' })
  expires_at!: Date;

  @ApiProperty({ type: UserDto })
  user!: UserDto;

  static from({ token, expiresAt, user }: SignedIn): SignedInDto {
    return { token, expires_at: expiresAt, user: UserDto.from(user) };
  }
}
