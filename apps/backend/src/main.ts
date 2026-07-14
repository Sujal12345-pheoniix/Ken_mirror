// ============================================================================
// DUPLI BACKEND - BOOTSTRAP ENTRYPOINT
// ============================================================================

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Enable CORS for frontend visual dashboards and extension calls
  app.enableCors({
    origin: '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: 'Content-Type, Accept, Authorization',
    credentials: true,
  });

  const port = process.env.PORT || 3000;
  console.log(`[Dupli Backend] Starting server on port ${port}...`);
  await app.listen(port);
  console.log(`[Dupli Backend] Application ready. Gateway running at http://localhost:${port}`);
}

bootstrap();
