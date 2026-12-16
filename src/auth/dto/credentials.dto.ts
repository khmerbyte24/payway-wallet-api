import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;

export class EmailDto {
  @ApiProperty({ example: 'dara@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class LoginDto extends EmailDto {
  @ApiProperty({ example: 'correct-horse-battery', format: 'password' })
  @IsString()
  @MaxLength(MAX_PASSWORD_LENGTH)
  password!: string;
}

export class RegisterDto extends EmailDto {
  @ApiProperty({
    example: 'correct-horse-battery',
    format: 'password',
    minLength: MIN_PASSWORD_LENGTH,
  })
  @IsString()
  @MinLength(MIN_PASSWORD_LENGTH)
  @MaxLength(MAX_PASSWORD_LENGTH)
  password!: string;
}

export class VerifyEmailDto extends LoginDto {
  @ApiProperty({ example: 'ABCD-2345', description: 'From the email. Case and dash do not matter.' })
  @Matches(/^[A-Za-z0-9 -]{8,12}$/, { message: 'code must be the 8 characters from the email' })
  code!: string;
}

export class ResetPasswordDto extends RegisterDto {
  @ApiProperty({ example: 'ABCD-2345', description: 'From the email. Case and dash do not matter.' })
  @Matches(/^[A-Za-z0-9 -]{8,12}$/, { message: 'code must be the 8 characters from the email' })
  code!: string;
}
