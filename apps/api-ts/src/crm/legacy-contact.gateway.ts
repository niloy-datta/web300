import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

type ContactResource = 'customers' | 'suppliers';

/** Delegate each read to the current authority; never cache a session or a response. */
@Injectable()
export class LegacyContactGateway
{
  async list(resource: ContactResource, rawUrl: string, authorization?: string): Promise<unknown>
  {
    if (!authorization || !/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)) throw new UnauthorizedException();
    const incoming = new URL(rawUrl, 'http://sidecar.invalid');
    const upstreamUrl = new URL('/api/' + resource, 'http://api:8080');
    for (const key of ['q', 'page', 'size'])
    {
      for (const value of incoming.searchParams.getAll(key)) upstreamUrl.searchParams.append(key, value);
    }
    let response: Response;
    try
    {
      response = await fetch(upstreamUrl, { method: 'GET', headers: { authorization }, redirect: 'error', signal: AbortSignal.timeout(3000) });
    } catch
    { throw new ServiceUnavailableException(); }
    if (response.status === 400) throw new BadRequestException();
    if (response.status === 401) throw new UnauthorizedException();
    if (response.status === 403) throw new ForbiddenException();
    if (response.status !== 200) throw new ServiceUnavailableException();
    let body: unknown;
    try
    { body = await response.json(); } catch
    { throw new ServiceUnavailableException(); }
    if (typeof body !== 'object' || body === null || !('content' in body) || !Array.isArray(body.content)) throw new ServiceUnavailableException();
    return body;
  }
}
