// ============================================================================
// DUPLI BACKEND - CQRS CREATE MIRROR COMMAND
// ============================================================================

import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';

export class CreateMirrorCommand {
  constructor(
    public readonly tenantId: string,
    public readonly name: string,
    public readonly baseUrl: string,
    public readonly authConfig?: any
  ) {}
}

@CommandHandler(CreateMirrorCommand)
export class CreateMirrorCommandHandler implements ICommandHandler<CreateMirrorCommand> {
  constructor() {}

  async execute(command: CreateMirrorCommand): Promise<{ jobId: string; status: string }> {
    const { tenantId, name, baseUrl } = command;
    console.log(`[CQRS Command] Initializing crawler job for ${name} under tenant ${tenantId}`);

    const jobId = Math.random().toString(36).substr(2, 9);

    // In production, this pushes the crawl request onto a BullMQ / Redis queue
    // which is consumed by Playwright worker processes.
    this.dispatchToCrawlerQueue(jobId, baseUrl, command.authConfig);

    return {
      jobId,
      status: 'queued'
    };
  }

  private dispatchToCrawlerQueue(jobId: string, url: string, auth: any): void {
    // Simulated async task queue execution
    setTimeout(() => {
      console.log(`[Crawler Worker] Job ${jobId} picked up from queue for crawling: ${url}`);
    }, 100);
  }
}
