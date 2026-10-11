import { Injectable, ServiceUnavailableException } from '@nestjs/common';

/** The sidecar cannot serve delegated routes when the authoritative Java API is unavailable. */
@Injectable()
export class LegacyApiReadiness
{
  async assertAvailable(): Promise<void>
  {
    try
    {
      const response = await fetch('http://api:8080/api/me', {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(1500),
      });
      const isProtectedEndpointResponding = response.status === 401;
      await response.body?.cancel();
      if (!isProtectedEndpointResponding) throw new Error('Unexpected legacy API readiness response');
    } catch
    {
      throw new ServiceUnavailableException();
    }
  }
}
