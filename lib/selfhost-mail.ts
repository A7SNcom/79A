import { appConfig } from '@/lib/runtime-config';
import 'server-only';
import { resolve4, resolveMx, resolveTxt } from 'node:dns/promises';
import { createPublicKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';

// Outbound-only: each authorized recipient's MX receives the message
// directly over TLS. Sign only when the published DKIM key matches ours;
// otherwise preserve the existing SPF-authenticated delivery path.
let signingCache: { until: number; domain: string; privateKey: string | null } | undefined;
async function verifiedSigningKey(domain: string) {
  if (signingCache && signingCache.domain === domain && signingCache.until > Date.now()) return signingCache.privateKey;
  let privateKey: string | null = null;
  try {
    const path = appConfig('DKIM_KEY_PATH');
    if (!path) throw new Error('Signing key unavailable');
    const candidate = await readFile(/* turbopackIgnore: true */ path, 'utf8');
    const expected = createPublicKey(candidate).export({ type: 'spki', format: 'der' }).toString('base64');
    const records = await Promise.race([
      resolveTxt(`s1._domainkey.${domain}`),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 3000)),
    ]);
    if (records.some(parts => {
      const fields = Object.fromEntries(parts.join('').split(';').map(field => {
        const i = field.indexOf('=');
        return i < 0 ? ['', ''] : [field.slice(0, i).trim().toLowerCase(), field.slice(i + 1).trim()];
      }));
      return fields.v === 'DKIM1' && fields.p === expected;
    })) privateKey = candidate;
  } catch { /* SPF remains available while the DNS record is missing or invalid. */ }
  signingCache = { domain, privateKey, until: Date.now() + 5 * 60 * 1000 };
  return privateKey;
}
export async function sendLoginCode(email: string, code: string) {
  const domain=appConfig('MAIL_DOMAIN');
  const helo=appConfig('MAIL_HELO');
  if (!domain || !helo) throw new Error('Mail transport not configured');
  const recipientDomain=email.slice(email.lastIndexOf('@')+1);
  const mx=await resolveMx(recipientDomain);
  if (!mx.length || mx.some(x=>x.exchange==='')) throw new Error('Recipient domain does not accept mail');
  const privateKey=await verifiedSigningKey(domain);
  let lastError: unknown;
  for (const entry of mx.sort((a,b)=>a.priority-b.priority).slice(0,3)) {
    try {
      const addresses=await resolve4(entry.exchange);
      if (!addresses.length) continue;
      const transport=nodemailer.createTransport({
        host:addresses[0],port:25,secure:false,requireTLS:true,name:helo,
        tls:{servername:entry.exchange,minVersion:'TLSv1.2'},
        connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
        ...(privateKey ? {dkim:{domainName:domain,keySelector:'s1',privateKey}} : {}),
      });
      await transport.sendMail({from:`حصى <noreply@${domain}>`,to:email,
        envelope:{from:`noreply@${domain}`,to:email},
        subject:'رمز الدخول إلى حصى',
        text:`رمز الدخول إلى حصى: ${code}\nصالح لمدة ١٠ دقائق. إذا لم تطلبه، فتجاهل الرسالة.`,
        html:`<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;padding:32px 16px;background:#f6f7f7;color:#202424;font-family:Arial,Tahoma,sans-serif"><div style="max-width:420px;margin:0 auto;padding:32px 26px;border:1px solid #e5e8e8;border-radius:18px;background:#fff;text-align:center"><div style="display:inline-block;padding:8px 14px;border-radius:10px;background:#242929;color:#fff;font-size:19px;font-weight:700">حصى</div><h1 style="margin:24px 0 8px;font-size:21px;font-weight:600">رمز الدخول</h1><div dir="ltr" style="margin:20px 0;padding:16px 8px;border-radius:12px;background:#f3f5f5;color:#202424;font-family:Arial,sans-serif;font-size:30px;font-weight:700;letter-spacing:8px">${code}</div><p style="margin:0;color:#6e7777;font-size:14px;line-height:1.8">صالح لمدة ١٠ دقائق. إذا لم تطلبه، فتجاهل الرسالة.</p></div></body></html>`});
      transport.close();
      return;
    } catch (error) { lastError=error; }
  }
  throw lastError || new Error('No recipient mail server available');
}
