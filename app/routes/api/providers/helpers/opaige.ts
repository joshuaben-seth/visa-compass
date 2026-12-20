import { minor } from '@/routes/api/billing/helpers/money.ts';
import { checkImageSize } from '@/routes/api/documents/helpers/image-size.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type {
  DocumentSummary,
  ServiceOrder,
  ServiceQuote,
  ServiceSelection,
} from '@shared/domain.ts';
import type {
  DocumentCheckResult,
  OpaigeResponse,
  ReviewPage,
} from '@shared/provider-types.ts';
import { type Env } from '@workers/env.ts';
import { and, eq } from 'drizzle-orm';
import { PDFDocument, PDFName } from 'pdf-lib';

const maxReviewPages = 200;

export async function reviewPDF(
  env: Env,
  userId: string,
  files: Pick<DocumentSummary, 'id' | 'name'>[],
) {
  const pdf = await PDFDocument.create();
  const pages = [];
  let bytes = 0;
  for (const f of files) {
    const doc = await database(env.DB)
      .select({ mime: schema.documents.mime, size: schema.documents.size })
      .from(schema.documents)
      .where(
        and(
          eq(schema.documents.id, f.id),
          eq(schema.documents.userId, userId),
          eq(schema.documents.status, 'ready'),
        ),
      )
      .get();
    if (!doc || (bytes += doc.size) > 40_000_000)
      throw new HttpError(400, 'Choose available files totalling less than 40 MB.');
    const object = await env.DOCUMENTS.get(userId + '/' + f.id);
    if (!object || object.size !== doc.size)
      throw new HttpError(400, 'A selected file is no longer available.');
    const input = await object.arrayBuffer();
    const start = pdf.getPageCount() + 1;
    try {
      if (doc.mime === 'application/pdf') {
        const source = await PDFDocument.load(input);
        if (pdf.getPageCount() + source.getPageCount() > maxReviewPages)
          throw new HttpError(
            400,
            'Choose files with no more than 200 pages in total.',
          );
        const form = source.getForm();
        if (form.getFields().length) form.flatten({ updateFieldAppearances: false });
        for (const page of source.getPages()) {
          page.node.delete(PDFName.of('Annots'));
          page.node.delete(PDFName.of('AA'));
        }
        for (const page of await pdf.copyPages(source, source.getPageIndices()))
          pdf.addPage(page);
      } else {
        if (pdf.getPageCount() >= maxReviewPages)
          throw new HttpError(
            400,
            'Choose files with no more than 200 pages in total.',
          );
        if (!['image/png', 'image/jpeg'].includes(doc.mime))
          throw new HttpError(415, 'Choose a PDF, PNG, or JPEG file.');
        checkImageSize(new Uint8Array(input), doc.mime);
        const image =
          doc.mime === 'image/png'
            ? await pdf.embedPng(input)
            : await pdf.embedJpg(input);
        const scale = Math.min(595 / image.width, 842 / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        pdf.addPage([width, height]).drawImage(image, { width, height, x: 0, y: 0 });
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        400,
        'Replace the unreadable or password-protected file “' +
          f.name +
          '” before requesting a provider check.',
      );
    }
    if (pdf.getPageCount() < start)
      throw new HttpError(400, 'A selected document has no pages.');
    pages.push({ id: f.id, name: f.name, start, end: pdf.getPageCount() });
  }
  const data = await pdf.save();
  if (data.byteLength > 40_000_000)
    throw new HttpError(400, 'The combined PDF exceeds 40 MB.');
  return { data, pages };
}

export class Opaige {
  constructor(private env: Env) {}
  async request(path: string, data?: unknown, key?: string) {
    if (!this.env.OPAIGE_API_KEY)
      throw new HttpError(503, 'Opaige is awaiting configuration.');
    const multipart = data instanceof FormData;
    const r = await fetch('https://opaige.com/api/company/v1' + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        Authorization: 'Bearer ' + this.env.OPAIGE_API_KEY,
        ...(data && !multipart ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: data ? (multipart ? data : JSON.stringify(data)) : undefined,
      signal: AbortSignal.timeout(55000),
    });
    if (!r.ok)
      throw new HttpError(
        r.status === 402 ? 402 : 502,
        'Opaige returned ' + r.status + '.',
      );
    return r.json<OpaigeResponse>();
  }
  async wallet(
    route: string,
    quote: Pick<ServiceQuote, 'route' | 'currency' | 'government'>,
    paid = false,
  ) {
    const balance = await this.request('/fee-balance');
    const item = balance.routes?.find((r) => (r.visa ?? r.route) === route);
    if (
      !item ||
      !(
        item.fee_payment === 'balance' ||
        item.balance === true ||
        item.fee_payments?.includes('balance') ||
        item.required_usd != null ||
        item.hold_usd != null
      ) ||
      item.fee_payment === 'self' ||
      item.balance === false
    )
      throw new HttpError(
        409,
        'Government fee collection is unavailable for this route.',
      );
    const amount =
      item.government_fee?.amount ?? item.government_amount ?? item.fee_amount;
    const currency =
      item.government_fee?.currency ?? item.government_currency ?? item.fee_currency;
    const hold =
      balance.currency === 'USD'
        ? (item.required_usd ?? item.hold_usd)
        : item.hold && item.hold.currency === balance.currency
          ? item.hold.amount
          : null;
    if (amount == null || currency !== quote.currency)
      throw new HttpError(409, 'The issuing authority’s fee needs verification.');
    const delta = minor(amount, currency) - minor(quote.government, currency);
    if (delta && (!paid || delta > 0))
      throw Object.assign(
        new HttpError(
          409,
          'The official fee has changed. Check the new amount before paying.',
        ),
        { details: { feeDifference: delta, currency } },
      );

    if (
      hold == null ||
      !(Number(hold) > 0) ||
      !Number.isFinite(Number(balance.available)) ||
      Number(balance.available) < Number(hold)
    )
      throw new HttpError(
        409,
        'Filing is waiting for government fee funds. Your payment has not been taken.',
      );
    return {
      hold: String(hold),
      currency: balance.currency,
      government: String(amount),
    };
  }
  async review(id: string, selection: ServiceSelection, pdf: Uint8Array) {
    const bytes =
      pdf.buffer instanceof ArrayBuffer
        ? new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength)
        : new Uint8Array(pdf);
    const fields = {
      destination: selection.destination,
      applies_from: selection.from,
      purpose: selection.purpose,
      ...(selection.depart
        ? { depart_date: selection.depart, return_date: selection.returnDate }
        : {}),
    };
    if (bytes.byteLength <= 4_000_000) {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
      form.set(
        'file',
        new Blob([bytes], { type: 'application/pdf' }),
        'application.pdf',
      );
      return this.request('/file-review', form, id);
    }
    const upload = await this.request('/file-review/uploads', {}, id + '-upload');
    if (
      typeof upload.upload_url !== 'string' ||
      !upload.upload_url.startsWith('https://') ||
      !upload.upload_id
    )
      throw new HttpError(502, 'Review upload link missing.');
    const sent = await fetch(upload.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: bytes,
      redirect: 'manual',
      signal: AbortSignal.timeout(55_000),
    });
    if (!sent.ok) throw new HttpError(502, 'The review upload could not be completed.');
    return this.request('/file-review', { ...fields, upload_id: upload.upload_id }, id);
  }
  intake(
    order: Pick<ServiceOrder, 'id'>,
    selection: ServiceSelection,
    quote: ServiceQuote,
  ) {
    return this.request(
      '/submissions/intakes',
      {
        visa: quote.route,
        ref: order.id,
        send: false,
        applicant: {
          full_name: selection.name,
          email: selection.email,
          nationality: selection.nationality,
        },
        trip: {
          depart_date: selection.depart,
          return_date: selection.returnDate,
          purpose: selection.purpose,
        },
      },
      order.id,
    );
  }
}

export function reviewResult(
  data: OpaigeResponse,
  pages: ReviewPage[],
): DocumentCheckResult {
  if (!data.id || !Array.isArray(data.findings))
    throw new Error('Incomplete review response');
  const pageName = (page: number) =>
    pages.find((f) => page >= f.start && page <= f.end);
  const evidence = (e: { page: number; text?: string }) => {
    const f = pageName(e.page);
    return {
      page: e.page,
      file: f?.name,
      localPage: f ? e.page - f.start + 1 : null,
      text: e.text,
    };
  };
  return {
    summary:
      typeof data.message_to_traveller === 'string'
        ? data.message_to_traveller
        : typeof data.summary === 'string'
          ? data.summary
          : undefined,
    completeness: data.completeness,
    documents: data.documents,
    unread: (data.unread_pages || []).map((p) =>
      evidence({
        page: typeof p === 'number' ? p : p.page,
        text: typeof p === 'number' ? undefined : p.reason,
      }),
    ),
    findings: data.findings.map((f) => ({
      severity: f.severity,
      title: f.title,
      why: f.why,
      fix: f.fix,
      evidence: (f.evidence || []).map(evidence),
    })),
  };
}
