import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Access, type AuthenticatedRequest } from '../auth/access.decorator.js';
import { ErrorResponse } from '../common/error-response.dto.js';
import {
  IssueResponse,
  IssuesQueryDto,
  IssuesResponse,
  ResolveIssueDto,
  RunsResponse,
} from './dto/reconciliation.dto.js';
import { ReconciliationService } from './reconciliation.service.js';

@ApiTags('reconciliation')
@Access('admin')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Post('runs')
  @HttpCode(202)
  @ApiOperation({ summary: 'Repeat the report up to yesterday now, in the background' })
  @ApiAcceptedResponse({ schema: { example: { success: true } } })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Already running' })
  async start(): Promise<{ success: true }> {
    await this.reconciliation.startNow();
    return { success: true };
  }

  @Get('runs')
  @ApiOperation({ summary: 'Get the last 31 reports, newest first' })
  @ApiOkResponse({ type: RunsResponse })
  async runs(): Promise<RunsResponse> {
    return { success: true, data: await this.reconciliation.listRuns() };
  }

  @Get('issues')
  @ApiOperation({ summary: 'List differences that a person has to look at, newest first' })
  @ApiOkResponse({ type: IssuesResponse })
  async issues(@Query() { includeResolved }: IssuesQueryDto): Promise<IssuesResponse> {
    return { success: true, data: await this.reconciliation.listIssues(includeResolved) };
  }

  @Post('issues/:id/resolve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Close an issue with a note about what was done',
    description: 'Moves no money. The issue opens again if its numbers change.',
  })
  @ApiOkResponse({ type: IssueResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Already resolved, or its numbers changed' })
  async resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { detail, note }: ResolveIssueDto,
    @Req() { user }: AuthenticatedRequest,
  ): Promise<IssueResponse> {
    return {
      success: true,
      data: await this.reconciliation.resolveIssue(id, detail, note, user?.id ?? null),
    };
  }
}
