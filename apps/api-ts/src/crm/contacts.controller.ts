import { Controller, Get, Headers, Inject, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { LegacyContactGateway } from './legacy-contact.gateway';

@Controller('api')
@ApiBearerAuth()
export class ContactsController
{
  constructor(@Inject(LegacyContactGateway) private readonly contacts: LegacyContactGateway)
  {}
  @Get('customers')
  @ApiOperation({ summary: 'Read customers from the legacy authority' })
  @ApiResponse({ status: 200, description: 'Legacy customer page' })
  customers(@Req() request:
  { url: string }, @Headers('authorization') token?: string): Promise<unknown>
  {
    return this.contacts.list('customers', request.url, token);
  }
  @Get('suppliers')
  @ApiOperation({ summary: 'Read suppliers from the legacy authority' })
  @ApiResponse({ status: 200, description: 'Legacy supplier page' })
  suppliers(@Req() request:
  { url: string }, @Headers('authorization') token?: string): Promise<unknown>
  {
    return this.contacts.list('suppliers', request.url, token);
  }
}
