import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Access, type AuthenticatedRequest } from '../auth/access.decorator.js';
import { ApiResponseOf, ResponseDto } from '../common/dto/default-response.dto.js';
import { ErrorResponse } from '../common/dto/error-response.dto.js';
import { IssueDto, IssuesQueryDto, ResolveIssueDto, RunDto } from './dto/reconciliation.dto.js';
import { ReconciliationService } from './reconciliation.service.js';

@ApiTags('RECONCILIATION')
@Access('admin')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Post('runs')
  @HttpCode(202)
  @ApiOperation({ summary: 'Repeat the report up to yesterday now, in the background' })
  @ApiResponseOf(null, { status: HttpStatus.ACCEPTED })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Already running' })
  async start(): Promise<ResponseDto> {
    await this.reconciliation.startNow();
    return new ResponseDto();
  }

  @Get('runs')
  @ApiOperation({ summary: 'Get the last 31 reports, newest first' })
  @ApiResponseOf(RunDto, { isArray: true })
  async runs(): Promise<ResponseDto<RunDto[]>> {
    return new ResponseDto(await this.reconciliation.listRuns());
  }

  @Get('issues')
  @ApiOperation({ summary: 'List differences that a person has to look at, newest first' })
  @ApiResponseOf(IssueDto, { isArray: true })
  async issues(@Query() { include_resolved }: IssuesQueryDto): Promise<ResponseDto<IssueDto[]>> {
    return new ResponseDto(await this.reconciliation.listIssues(include_resolved));
  }

  @Post('issues/:uid/resolve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Close an issue with a note about what was done',
    description: 'Moves no money. The issue opens again if its numbers change.',
  })
  @ApiResponseOf(IssueDto)
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Already resolved, or its numbers changed' })
  async resolve(
    @Param('uid', ParseUUIDPipe) uid: string,
    @Body() { detail, note }: ResolveIssueDto,
    @Req() { user }: AuthenticatedRequest,
  ): Promise<ResponseDto<IssueDto>> {
    const issue = await this.reconciliation.resolveIssue(uid, detail, note, user?.uid ?? null);
    return new ResponseDto(issue);
  }
}
