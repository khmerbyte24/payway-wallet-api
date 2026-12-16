import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Env, validateEnv } from './env.js';

@Global()
@Module({
  // ConfigModule only loads .env into process.env; the factory validates it at boot.
  imports: [ConfigModule.forRoot()],
  providers: [{ provide: Env, useFactory: () => validateEnv(process.env) }],
  exports: [Env],
})
export class EnvModule {}
