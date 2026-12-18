import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

export const API_PREFIX = 'api/v1';

/** Routes served at the root instead of under API_PREFIX. */
const UNPREFIXED_ROUTES = ['health', 'ready'];

/**
 * Application-wide HTTP setup. main.ts, the OpenAPI script and the integration tests all
 * call this, so tests exercise exactly the configuration that runs in production.
 */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX, { exclude: UNPREFIXED_ROUTES });
}

/** Builds the OpenAPI document from the controllers and DTOs registered in the app. */
export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Movie Library API')
    .setDescription('REST API for the movie library.')
    // The version of the API contract, not of the build: keeps the generated file stable.
    .setVersion('1')
    .build();

  return SwaggerModule.createDocument(app, config);
}

/** Serves Swagger UI at /docs and the raw document at /docs/openapi.json. */
export function setupSwaggerUi(app: INestApplication, document: OpenAPIObject): void {
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs/openapi.json',
    yamlDocumentUrl: 'docs/openapi.yaml',
  });
}
