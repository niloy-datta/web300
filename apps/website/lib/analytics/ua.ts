

export type Device = 'desktop' | 'mobile' | 'tablet';
export type ParsedAgent =
{ device: Device; browser: string; os: string; bot: boolean };

const BOT_PATTERN = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|prerender|facebookexternalhit|embedly|preview|monitor|uptime|curl\/|wget|python-requests|httpclient|axios|node-fetch|go-http|java\//i;

export function parseUserAgent(userAgent: string | null | undefined): ParsedAgent
{
  const ua = (userAgent ?? '').slice(0, 400);
  const bot = !ua || BOT_PATTERN.test(ua);

  let device: Device = 'desktop';
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) device = 'tablet';
  else if (/mobi|iphone|ipod|android.*mobile|windows phone/i.test(ua)) device = 'mobile';

  let browser = 'Other';
  if (/edg(e|a|ios)?\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua)) browser = 'Safari';

  let os = 'Other';
  if (/windows/i.test(ua)) os = 'Windows';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/cros/i.test(ua)) os = 'ChromeOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  return { device, browser, os, bot };
}
