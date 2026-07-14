// ============================================================================
// DUPLI BACKEND - MAIN APPLICATION MODULE
// ============================================================================

import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { CrawlerController } from './presentation/crawler.controller';
import { SimulationController } from './presentation/simulation.controller';
import { CreateMirrorCommandHandler } from './application/commands/create-mirror.command';
import { AIUnderstandingEngine } from './infrastructure/ai/understanding.engine';

const CommandHandlers = [CreateMirrorCommandHandler];

@Module({
  imports: [CqrsModule],
  controllers: [CrawlerController, SimulationController],
  providers: [
    ...CommandHandlers,
    AIUnderstandingEngine
  ]
})
export class AppModule {}
