import { trackConversion } from '@/lib/analytics/tracker';

export type FormStatus = 'idle' | 'submitting' | 'success' | 'mailto' | 'error';
export type SubmitResult = 'sent' | 'mailto';



export async function submitLead(form: HTMLFormElement, subject: string, endpoint: string, fallbackEmail: string): Promise<SubmitResult>
{
  const data = new FormData(form);
  const payload: Record<string, string> = {};

  for (const [key, value] of data.entries())
  {
    if (typeof value === 'string') payload[key] = value.trim();
  }

  if (payload.website) throw new Error('Unable to submit this request');

  delete payload.website;
  payload.type = subject;

  if (!endpoint)
  {
    const { type, ...fields } = payload;
    const body = Object.entries(fields).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join('\n');
    trackConversion(/quote/i.test(subject) ? 'quote' : 'contact');
    window.location.href = `mailto:${fallbackEmail}?subject=${encodeURIComponent(type)}&body=${encodeURIComponent(body)}`;
    return 'mailto';
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok)
  {
    throw new Error('Form submission failed');
  }

  trackConversion(/quote/i.test(subject) ? 'quote' : 'contact');
  return 'sent';
}
