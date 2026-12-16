import { ApiProperty } from '@nestjs/swagger';
import type { SignedIn } from '../auth.service.js';
import { USER_ROLES, type User, type UserRole } from '../user.entity.js';

export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'dara@example.com' })
  email!: string;

  @ApiProperty({ enum: USER_ROLES })
  role!: UserRole;

  static from({ id, email, role }: User): UserDto {
    return { id, email, role };
  }
}

export class SignedInDto {
  @ApiProperty({ description: 'Send it as "Authorization: Bearer <token>". Shown only once.' })
  token!: string;

  @ApiProperty()
  expiresAt!: Date;

  @ApiProperty({ type: UserDto })
  user!: UserDto;

  static from({ token, expiresAt, user }: SignedIn): SignedInDto {
    return { token, expiresAt, user: UserDto.from(user) };
  }
}

export class SignedInResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: SignedInDto })
  data!: SignedInDto;
}

export class UserResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: UserDto })
  data!: UserDto;
}
