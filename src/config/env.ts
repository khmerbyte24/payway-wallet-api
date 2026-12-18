import { plainToInstance, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  validateSync,
} from 'class-validator';
import { isPublicKeyPem } from '../payway/payway.rsa.js';

/** Validated environment. Inject this class instead of reading process.env. */
export class Env {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3200;

  @Matches(/^postgres(ql)?:\/\//)
  DATABASE_URL!: string;

  @IsString()
  @MinLength(16)
  API_KEY!: string;

  @IsUrl({ require_tld: false, require_protocol: true, protocols: ['http', 'https'] })
  PAYWAY_BASE_URL: string = 'https://checkout-sandbox.payway.com.kh';

  @IsNotEmpty()
  @MaxLength(30)
  PAYWAY_MERCHANT_ID!: string;

  @IsNotEmpty()
  PAYWAY_API_KEY!: string;

  /** Encrypts refund requests. Without it refunds are off. */
  @ValidateIf((env: Env) => env.PAYWAY_RSA_PUBLIC_KEY !== '')
  @ValidateBy({
    name: 'isPublicKeyPem',
    validator: {
      validate: isPublicKeyPem,
      defaultMessage: () => 'must be the RSA PUBLIC key from PayWay, in PEM format and in quotes',
    },
  })
  PAYWAY_RSA_PUBLIC_KEY: string = '';

  // PayWay limits the Base64 form to 255 characters, which is 189 raw bytes.
  @IsUrl({ require_tld: false, require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(189)
  PAYWAY_CALLBACK_URL!: string;

  @IsNotEmpty()
  @MaxLength(20)
  PAYWAY_QR_TEMPLATE: string = 'template3_color';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  PAYWAY_TIMEOUT_MS: number = 15_000;

  @IsUrl({ require_tld: false, require_protocol: true, protocols: ['http', 'https'] })
  BAKONG_BASE_URL: string = 'https://api-bakong.nbc.gov.kh';

  /** The Bakong account that receives KHQR payments, such as shop@aclb. Empty turns Bakong off. */
  @ValidateIf((env: Env) => env.BAKONG_ACCOUNT_ID !== '')
  @Matches(/^[^@\s]+@[^@\s]+$/, { message: 'BAKONG_ACCOUNT_ID must look like name@bank' })
  @MaxLength(32)
  BAKONG_ACCOUNT_ID: string = '';

  /** Token from api-bakong.nbc.gov.kh. It expires, so renew it before then. */
  @ValidateIf((env: Env) => env.BAKONG_ACCOUNT_ID !== '')
  @IsNotEmpty({ message: 'BAKONG_TOKEN is required when BAKONG_ACCOUNT_ID is set' })
  BAKONG_TOKEN: string = '';

  /** Shown to the payer in their banking app. KHQR allows 25 characters. */
  @ValidateIf((env: Env) => env.BAKONG_ACCOUNT_ID !== '')
  @IsNotEmpty({ message: 'BAKONG_MERCHANT_NAME is required when BAKONG_ACCOUNT_ID is set' })
  @MaxLength(25)
  BAKONG_MERCHANT_NAME: string = '';

  @IsNotEmpty()
  @MaxLength(15)
  BAKONG_MERCHANT_CITY: string = 'Phnom Penh';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BAKONG_TIMEOUT_MS: number = 15_000;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT: number = 300;

  @Matches(/^smtps?:\/\//)
  SMTP_URL!: string;

  @Matches(/^[^<>]*<[^<>@\s]+@[^<>@\s]+>$/, {
    message: 'MAIL_FROM must look like: My Shop <no-reply@example.com>',
  })
  MAIL_FROM!: string;

  /** Reverse proxies in front of the app. Needed to see the real client IP. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  TRUST_PROXY_HOPS: number = 0;

  /**
   * Seconds between rounds of the job that settles pending payments and refunds.
   * 0 turns it off; then keep it on in another server, or refunds may stay PROCESSING.
   */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3600)
  PENDING_CHECK_SECONDS: number = 30;

  /** Hour in Cambodia (0-23) from which the daily reconciliation runs. -1 turns it off. */
  @Type(() => Number)
  @IsInt()
  @Min(-1)
  @Max(23)
  RECONCILE_HOUR: number = 2;
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { exposeDefaultValues: true });
  const errors = validateSync(env);
  if (errors.length > 0) {
    const details = errors.map(
      (error) => `  ${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`,
    );
    throw new Error(`Invalid environment variables:\n${details.join('\n')}`);
  }
  return env;
}
