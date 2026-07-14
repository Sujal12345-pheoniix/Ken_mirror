// ============================================================================
// DUPLI BACKEND - CRAWLER CONTROLLER
// ============================================================================

import { Controller, Post, Get, Body, Param } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { CreateMirrorCommand } from '../application/commands/create-mirror.command';

@Controller('api/v1/crawler')
export class CrawlerController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('jobs')
  async createJob(
    @Body() body: { tenantId: string; name: string; baseUrl: string; authConfig?: any }
  ) {
    return this.commandBus.execute(
      new CreateMirrorCommand(body.tenantId, body.name, body.baseUrl, body.authConfig)
    );
  }

  @Get('jobs/:id')
  async getJobStatus(@Param('id') id: string) {
    // In production, this pulls live job execution indicators from Postgres/Redis
    return {
      jobId: id,
      status: 'crawling',
      pagesCrawled: 12,
      assetsCaptured: 84,
      errorLog: null
    };
  }

  @Post('pages/snapshot')
  async uploadPageSnapshot(
    @Body() body: { appId: string; route: string; title: string; domHtml: string }
  ) {
    console.log(`[REST API] Page snapshot received for App ${body.appId} on Route ${body.route}`);
    // In production, uploads to AWS S3 / Cloudflare R2 and creates a record in captured_pages
    return {
      success: true,
      snapshotUrl: `https://s3.dupli.io/snapshots/${body.appId}/${Buffer.from(body.route).toString('base64')}.html`
    };
  }

  @Post('sessions/finalize')
  async finalizeSession(
    @Body() body: { appId: string; cookies: any[] }
  ) {
    console.log(`[REST API] Finalizing session for App: ${body.appId}. Extracted ${body.cookies.length} auth cookies.`);
    // Save authentication details & queue deep asset analyzer runner
    return {
      success: true,
      message: 'Authentication session successfully recorded. Mirror building scheduled.'
    };
  }
}
