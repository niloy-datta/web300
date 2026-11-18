


export type LeadKind = 'quote' | 'contact';

export type Lead =
{
  kind: LeadKind;
  fields: Record<string, string>;
  visitorEmail: string;
  visitorName: string;
};

export const MAX_BODY_BYTES = 16 * 1024;

const SUBJECTS: Record<string, LeadKind> = {
  'New freight quote request — SHL International': 'quote',
  'New website inquiry — SHL International': 'contact',
};

const FIELDS: Record<LeadKind,
{ required: string[]; optional: string[] }> = {
  quote: {
    required: ['name', 'email', 'transportMode', 'originCountry', 'destinationCountry', 'cargoDescription', 'packages', 'weightKg'],
    optional: ['company', 'phone', 'originCity', 'destinationCity', 'lengthCm', 'widthCm', 'heightCm', 'shippingDate', 'customsClearance', 'insurance', 'warehousing', 'notes'],
  },
  contact: {
    required: ['name', 'email', 'inquiryType', 'message'],
    optional: ['companyName', 'phone', 'country'],
  },
};

const LIMITS: Record<string, number> = { message: 2000, cargoDescription: 1000, notes: 1000, default: 200 };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Strips control characters and trims. Returns '' for non-strings. */
export function cleanValue(value: unknown, max: number): string
{
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

/** Escapes text for safe use inside HTML. */
export function escapeHtml(text: string): string
{
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export type Validation =
{ ok: true; lead: Lead } |
{ ok: false; error: string };

export function validateLead(body: unknown): Validation
{
  if (!isRecord(body)) return { ok: false, error: 'Invalid request.' };


  if (cleanValue(body.website, 200)) return { ok: true, lead: { kind: 'contact', fields: {}, visitorEmail: '', visitorName: '' } };

  const kind = typeof body.type === 'string' ? SUBJECTS[body.type] : undefined;
  if (!kind) return { ok: false, error: 'Unknown enquiry type.' };

  if (!['on', 'true', true].includes(body.privacyConsent as string | boolean))
  {
    return { ok: false, error: 'Please accept the privacy notice to send your enquiry.' };
  }

  const spec = FIELDS[kind];
  const fields: Record<string, string> = {};
  for (const key of [...spec.required, ...spec.optional])
  {
    const max = LIMITS[key] ?? LIMITS.default;
    const value = cleanValue(body[key], max);
    if (value) fields[key] = value;
  }
  for (const key of spec.required)
  {
    if (!fields[key]) return { ok: false, error: `Please fill in: ${key}.` };
  }
  if (!EMAIL.test(fields.email)) return { ok: false, error: 'Please enter a valid email address.' };

  return {
    ok: true,
    lead: { kind, fields, visitorEmail: fields.email, visitorName: fields.name },
  };
}

const LABELS: Record<string, string> = {
  name: 'Name', company: 'Company', companyName: 'Company', email: 'Email', phone: 'Phone', country: 'Country',
  transportMode: 'Transport mode', originCountry: 'Origin country', originCity: 'Origin city', destinationCountry: 'Destination country',
  destinationCity: 'Destination city', cargoDescription: 'Cargo', packages: 'Packages', weightKg: 'Weight (kg)',
  lengthCm: 'Length (cm)', widthCm: 'Width (cm)', heightCm: 'Height (cm)', shippingDate: 'Preferred ship date',
  customsClearance: 'Customs clearance', insurance: 'Insurance', warehousing: 'Warehousing', notes: 'Notes',
  inquiryType: 'Enquiry type', message: 'Message',
};

export function buildEmail(lead: Lead, to: string, from: string)
{
  const title = lead.kind === 'quote' ? 'New freight quote request' : 'New website enquiry';
  const subject = `${title} from ${lead.visitorName.slice(0, 80)}`;
  const order = [...FIELDS[lead.kind].required, ...FIELDS[lead.kind].optional];
  const rows = order.filter((key) => lead.fields[key]).map((key) => [LABELS[key] ?? key, lead.fields[key]] as const);

  const text = [title, '', ...rows.map(([label, value]) => `${label}: ${value}`), '', 'Reply directly to this email to contact the visitor.'].join('\n');
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1a1a1a">
<h2 style="margin:0 0 12px">${escapeHtml(title)}</h2>
<table cellpadding="6" style="border-collapse:collapse;font-size:14px">
${rows.map(([label, value]) => `<tr><td style="border-bottom:1px solid #e5e5e5;color:#555;vertical-align:top"><b>${escapeHtml(label)}</b></td><td style="border-bottom:1px solid #e5e5e5;white-space:pre-wrap">${escapeHtml(value)}</td></tr>`).join('\n')}
</table>
<p style="color:#777;font-size:12px">Reply directly to this email to contact the visitor.</p>
</body></html>`;

  return { from, to, subject, text, html, reply_to: lead.visitorEmail };
}
