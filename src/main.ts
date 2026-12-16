import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';
import { Env } from './config/env.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule);
const { PORT, TRUST_PROXY_HOPS } = app.get(Env);
app.set('trust proxy', TRUST_PROXY_HOPS);
setupApp(app);
await app.listen(PORT);
new Logger('Bootstrap').log(`Swagger UI: http://localhost:${PORT}/docs`);
