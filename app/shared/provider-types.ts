export interface BachsEvent {
  id: string;
  type: string;
  created_at?: string;
  data: BachsResponse;
}
export interface BachsResponse {
  id?: string;
  product_id?: string;
  customer_id?: string;
  payment_status?: string;
  succeeded_at?: string;
  charge?: {
    subscription_id?: string;
    invoice?: { subscription_id?: string };
    amount?: string | number;
    currency?: string;
    status?: string;
  };
  checkout_id?: string;
  checkout_url?: string;
  portal_url?: string;
  url?: string;
  status?: string;
  currency?: string;
  amount?: string | number;
  amount_paid?: string | number;
  amount_remaining?: string | number;
  charge_id?: string;
  payment_id?: string;
  fee_bearer?: string;
  processing_fee?: string;
  processing_fee_currency?: string;
  subscription_id?: string;
  invoice_id?: string;
  reference?: string;
  period_end?: string;
  period_start?: string;
  created_at?: string;
  paid_at?: string;
  expires_at?: string;
  refund_id?: string;
  refund?: { id?: string };
  customer?: { id?: string; customer_id?: string };
  subscription?: { id?: string; subscription_id?: string };
  metadata?: {
    vc_service_order?: string;
    vc_order_id?: string;
    product_id?: string;
    customer_id?: string;
    payment_status?: string;
    succeeded_at?: string;
    charge?: {
      subscription_id?: string;
      invoice?: { subscription_id?: string };
      amount?: string | number;
      currency?: string;
      status?: string;
    };
    checkout_id?: string;
  };
}
export interface ResearchModelResult {
  language?: string;
  more?: boolean;
  routes?: ResearchModelRoute[];
  fields?: Record<string, ResearchModelField>;
  steps?: ResearchModelStep[];
  source_published_on?: ResearchModelField;
  exemptions?: Record<string, ResearchModelField>;
}
export interface ResearchModelField extends Record<string, unknown> {
  source?: string;
  reason?: string;
  confidence?: number;
  value?: unknown;
  not_applicable?: boolean;
}
export interface ResearchModelRoute extends ResearchModelField {
  title?: string;
}
export interface ResearchModelStep extends ResearchModelField {
  id?: string;
  label?: string;
  detail?: string;
  document?: boolean;
  documentTag?: string;
  passport_countries?: string[];
}
export interface ReviewPage {
  id: string;
  name: string;
  start: number;
  end: number;
}
export interface OpaigeFeeRoute {
  visa?: string;
  route?: string;
  fee_payment?: string;
  balance?: boolean;
  fee_payments?: string[];
  required_usd?: string | number;
  hold_usd?: string | number;
  government_fee?: { amount: string | number; currency: string };
  government_amount?: string | number;
  fee_amount?: string | number;
  government_currency?: string;
  fee_currency?: string;
  hold?: { currency: string; amount: string | number };
}
export interface OpaigeResponse {
  id?: string;
  intake_url?: string;
  sign_url?: string;
  declaration_accepted_at?: string;
  submission?: { id: string };
  ref?: string;
  status?: string;
  state?: string;
  url?: string;
  action_url?: string;
  upload_url?: string;
  upload_id?: string;
  currency?: string;
  available?: string | number;
  routes?: OpaigeFeeRoute[];
  fee?: {
    state?: string;
    government_amount?: string | number;
    government_fee?: { amount: string | number; currency: string };
    government_currency?: string;
  };
  paid?: boolean;
  trn?: string;
  next_step?: string;
  next?: string;
  submitted?: boolean;
  intake_id?: string;
  submission_id?: string;
  message?: string;
  reason?: string;
  expires_at?: string;
  visa?: string;
  complete?: boolean;
  message_to_traveller?: string;
  summary?: string | Record<string, number>;
  completeness?: unknown;
  documents?: unknown[];
  unread_pages?: (number | { page: number; reason?: string })[];
  findings?: {
    severity?: string;
    title: string;
    why?: string;
    fix?: string;
    evidence?: { page: number; text?: string }[];
  }[];
}

export interface DocumentCheckEvidence {
  page: number;
  file?: string;
  localPage: number | null;
  text?: string;
}
export interface DocumentCheckResult {
  summary?: string;
  completeness?: unknown;
  documents?: unknown[];
  unread: DocumentCheckEvidence[];
  findings: {
    severity?: string;
    title: string;
    why?: string;
    fix?: string;
    evidence: DocumentCheckEvidence[];
  }[];
}
