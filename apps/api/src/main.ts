import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp, createOpenApiDocument, setupSwaggerUi } from './app.setup.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  setupSwaggerUi(app, createOpenApiDocument(app));

  // Run onModuleDestroy / onApplicationShutdown hooks on SIGTERM and SIGINT (docker stop, Ctrl+C).
  app.enableShutdownHooks();

  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port, config.host);
  Logger.log(`Listening on http://${config.host}:${config.port}`, 'Bootstrap');
}

await bootstrap();
