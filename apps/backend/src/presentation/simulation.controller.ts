// ============================================================================
// DUPLI BACKEND - SIMULATION CONTROLLER
// ============================================================================

import { Controller, Post, Get, Body, Param } from '@nestjs/common';

@Controller('api/v1/simulations')
export class SimulationController {
  constructor() {}

  @Get('envs/:id/state')
  async getSimulationState(@Param('id') id: string) {
    // In production, pulls the configuration schema and mock data for client injection
    return {
      envId: id,
      name: 'Acme Billing Practice Sandbox',
      initialState: {
        users: [
          { id: '1', name: 'John Doe', email: 'john@acme.com', role: 'Billing Admin' }
        ],
        transactions: []
      },
      apiInterceptRules: [
        { urlPattern: '^/api/users$', method: 'GET', statePath: 'users' },
        { urlPattern: '^/api/users$', method: 'POST', statePath: 'users' }
      ],
      latencyRangeMs: [200, 600]
    };
  }

  @Post('sessions')
  async createLearnerSession(
    @Body() body: { workflowId: string; simEnvId: string; userId: string }
  ) {
    console.log(`[REST API] Opening new practice session for User ${body.userId} on Workflow ${body.workflowId}`);
    return {
      sessionId: Math.random().toString(36).substr(2, 9),
      currentStepNumber: 1,
      status: 'active',
      startedAt: new Date()
    };
  }

  @Post('sessions/:id/events')
  async recordLearnerEvent(
    @Param('id') sessionId: string,
    @Body() body: { eventType: string; selector?: string; payload?: any; isCorrect?: boolean }
  ) {
    console.log(`[REST API] Recording interaction event [${body.eventType}] for Session ${sessionId}`);
    // Save to analytical timeline (learner_events table) for telemetry assessments
    return {
      success: true,
      timestamp: new Date()
    };
  }
}
