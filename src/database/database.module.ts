import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** The tables are made by `prisma migrate deploy`, which `npm start` runs first. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
