import { Controller, Get, Inject, Module } from '@nestjs/common';
import type { DependencyHealth, ProcessHealth } from '@shl/api-contracts';
import { IdentityController } from './identity/identity.controller';
import { IdentityGateway } from './identity/identity.gateway';
import { ContactsController } from './crm/contacts.controller';
import { LegacyContactGateway } from './crm/legacy-contact.gateway';
import { LegacyApiReadiness } from './health/legacy-api-readiness';
@Controller('health')
export class HealthController
{
  constructor(@Inject(LegacyApiReadiness) private readonly legacyApiReadiness: LegacyApiReadiness)
  {}
  @Get('live') live(): ProcessHealth
  { return { status: 'ok', scope: 'process' }; }
  @Get('ready') async ready(): Promise<DependencyHealth>
  {
    await this.legacyApiReadiness.assertAvailable();
    return { status: 'ok', scope: 'dependencies' };
  }
}
@Module({ controllers: [HealthController, IdentityController, ContactsController], providers: [IdentityGateway, LegacyContactGateway, LegacyApiReadiness] })
export class AppModule
{}
