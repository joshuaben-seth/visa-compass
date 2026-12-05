import {
  checkbox,
  dateField,
  escape,
  field,
  input,
  option,
  select,
  sidePanel,
  submit,
  searchablePicker,
} from './ui.ts';
import { countryOptions, countryPicker } from './countries.ts';
const serviceNames = {
  difference: 'Government fee difference',
  staff: 'Staff document review',
  review: 'Opaige file review',
  filing: 'Government filing',
};
const stateNames = {
  extra_fee: 'Government fee difference due',
  quoted: 'Check your price',
  checkout: 'Awaiting payment',
  expired: 'Quote expired',
  stale: 'Quote changed or cancelled',
  paid: 'Payment confirmed',
  staff_queue: 'With the review team',
  applicant: 'Action needed',
  complete: 'Complete',
  attention: 'With the support team',
  awaiting_funds: 'Preparing government payment',
  fee_due: 'Government payment outstanding',
  reconciling: 'Checking filing status',
  refunded: 'Refund sent',
  refunding: 'Refund in progress',
  refund_failed: 'Refund needs attention',
};
const names = { immigrationok: 'ImmigrationOK', sherpa: 'Sherpa', opaige: 'Opaige' };
const choices = (key, label, values, current) =>
  field(
    label,
    key,
    select(
      key,
      values.map(([v, l]) => option(v, current, l)),
    ),
  );
const entry = (key, label, value = '', attrs = '') => field(label, key, input(key, value, attrs));
const tick = (name, label, checked = false, required = false) =>
  '<label class="row">' +
  checkbox('name="' + escape(name) + '" ' + (required ? 'required' : ''), checked) +
  escape(label) +
  '</label>';
const form = (attrs, html) => '<form class="flow" ' + attrs + '>' + html + '</form>';
const attrs = (k, v) => 'data-' + k + '="' + escape(v) + '"';
const options = (vs) => vs.map((v) => [v, v]);
const cost = (currency, value) => escape(currency + ' ' + value);
function modeField(prefix, current, override = false) {
  return choices(
    prefix + 'mode',
    'Markup method',
    [
      ...(override ? [['', 'Use service default']] : []),
      ['percent', 'Percentage of provider service fee'],
      ['flat', 'Flat amount'],
    ],
    current,
  );
}
function currencyField(prefix, currency) {
  return choices(prefix + 'currency', 'Currency', options(Intl.supportedValuesOf('currency')), currency);
}
function pathPicker(prefix, paths, id) {
  return field(
    'Pathway',
    prefix + 'pathway_id',
    searchablePicker(
      prefix + 'pathway_id',
      paths.map((p) => [p.id, p.country + ' · ' + p.title]),
      id ? [id] : [],
      { placeholder: 'Choose a pathway', noun: 'pathway' },
    ),
  );
}
export function providersPage(data, params = new URLSearchParams()) {
  const providers = data.providers
    .map((p) => {
      const k = p.id + '-',
        cap =
          p.id === 'opaige'
            ? 'Document review and supported government filings'
            : p.id === 'sherpa'
              ? 'Visit visas and travel authorisations'
              : 'Work, study and residence pathways';
      return (
        '<section class="panel flow"><h3>' +
        names[p.id] +
        '</h3><p>' +
        cap +
        ' · ' +
        (p.enabled ? 'Active' : 'Off') +
        '</p>' +
        (p.id === 'opaige'
          ? ''
          : '<p>' +
            escape(
              p.last_error ||
                (p.run_id
                  ? 'Import in progress'
                  : p.checked_at
                    ? 'Last import ' + p.checked_at.slice(0, 10)
                    : 'No completed import yet'),
            ) +
            '</p>') +
        sidePanel(
          'Manage ' + names[p.id],
          form(
            attrs('provider-form', 'provider') + ' ' + attrs('prefix', k) + ' ' + attrs('id', p.id),
            tick(k + 'enabled', 'Activate ' + names[p.id], !!p.enabled) +
              (p.id === 'opaige'
                ? ''
                : entry(
                    k + 'ttl_days',
                    'Maximum days to keep source data',
                    p.ttl_days,
                    'type="number" min="1" max="365" required',
                  )) +
              submit('Save settings'),
          ),
        ) +
        (p.enabled && p.id !== 'opaige'
          ? form(
              attrs('provider-form', 'sync') + ' ' + attrs('id', p.id),
              submit('Refresh catalogue', 'button-outline'),
            )
          : '') +
        '</section>'
      );
    })
    .join('');
  const defaults = data.defaults
    .map((d) => {
      const k = 'default-' + d.service + '-';
      return sidePanel(
        serviceNames[d.service],
        form(
          attrs('provider-form', 'default') + ' ' + attrs('prefix', k) + ' ' + attrs('service', d.service),
          modeField(k, d.mode) +
            entry(k + 'markup', 'Markup', d.markup, 'inputmode="decimal" required') +
            currencyField(k, d.currency) +
            submit('Save default'),
        ),
      );
    })
    .join('');
  function offer(o, service, index) {
    const k = 'offer-' + index + '-',
      p = o?.price,
      route = o?.route;
    const path = data.paths.find((x) => x.id === o?.pathway_id);
    const editor =
      (p
        ? '<p>Provider ' +
          cost(p.currency, p.supplier) +
          ' · Government ' +
          cost(p.currency, p.government) +
          ' · Markup ' +
          cost(p.currency, p.markup) +
          ' · Applicant total <strong>' +
          cost(p.currency, p.total) +
          '</strong></p>'
        : '') +
      form(
        attrs('provider-form', 'offer') + ' ' + attrs('prefix', k) + ' ' + attrs('service', service),
        (o ? input(k + 'pathway_id', o.pathway_id, 'type="hidden"') : '') +
          (o ? '' : pathPicker(k, data.paths, '')) +
          (service === 'filing'
            ? choices(
                k + 'route',
                'Opaige filing route',
                options(['au-600', 'ca-visitor', 'de-schengen', 'fr-schengen', 'nl-schengen', 'uk-visitor']),
                route,
              )
            : '') +
          entry(
            k + 'cost_reference',
            'Supplier rate card or contract reference',
            o?.cost_reference,
            'maxlength="250"',
          ) +
          currencyField(k, o?.currency || 'USD') +
          entry(k + 'supplier', 'Contracted provider service fee', o?.supplier, 'required inputmode="decimal"') +
          (service === 'filing'
            ? entry(k + 'government', 'Government fee at cost', o?.government, 'required inputmode="decimal"')
            : '') +
          dateField(k + 'expires', o?.expires?.slice(0, 10) || '', 'Prices valid through (UTC)') +
          modeField(k, o?.markup_mode || '', true) +
          entry(k + 'markup', 'Offer markup, if overriding the default', o?.markup, 'inputmode="decimal"') +
          tick(k + 'enabled', 'Offer this service to applicants', !!o?.enabled) +
          submit('Save offer'),
      );
    return o
      ? '<section class="flow"><h4>' +
          escape(path?.title + ' · ' + serviceNames[service]) +
          '</h4>' +
          editor +
          '</section>'
      : sidePanel('Add ' + serviceNames[service].toLowerCase(), editor);
  }
  const sources = data.sources.length
    ? sidePanel(
        'Review imported records',
        form(
          'data-provider-form="alias" data-prefix="source-"',
          field(
            'Provider record',
            'source-record',
            searchablePicker(
              'source-record',
              data.sources.map((s) => [
                JSON.stringify([s.provider, s.external_id]),
                (s.needs_mapping ? 'Needs mapping · ' : '') +
                  names[s.provider] +
                  ' · ' +
                  s.title +
                  ' · ' +
                  s.external_id +
                  (s.retail
                    ? ' · Retail ' + JSON.parse(s.retail).currency + ' ' + JSON.parse(s.retail).price
                    : '') +
                  ' · Valid until ' +
                  s.expires.slice(0, 10),
              ]),
              [],
              { placeholder: 'Find a record', noun: 'record' },
            ),
          ) +
            pathPicker('source-', data.paths, '') +
            submit('Link to pathway'),
        ),
      )
    : '';
  return (
    '<div class="stack"><h2>Visa providers</h2>' +
    providers +
    sources +
    '<section class="panel flow"><h3>Opaige pricing</h3><p>Set a default markup for each service. An offer can have its own price.</p>' +
    defaults +
    '</section>' +
    '<section class="panel flow"><h3>Route offers</h3>' +
    (!data.checkoutReady ? '<p>Paid checkout is awaiting configuration.</p>' : '') +
    data.offers
      .map((o) => {
        const path = data.paths.find((p) => p.id === o.pathway_id);
        return (
          '<p><a href="#/admin/providers?offer=' +
          encodeURIComponent(o.id) +
          '">' +
          escape((path?.country || '') + ' · ' + (path?.title || o.pathway_id) + ' · ' + serviceNames[o.service]) +
          '</a><br>' +
          (o.price
            ? 'Provider ' +
              cost(o.currency, o.price.supplier) +
              ' · Government ' +
              cost(o.currency, o.price.government) +
              ' · Applicant total ' +
              cost(o.currency, o.price.total)
            : 'Price needs confirmation') +
          '</p>'
        );
      })
      .join('') +
    (data.offers.some((o) => o.id === params.get('offer'))
      ? offer(
          data.offers.find((o) => o.id === params.get('offer')),
          data.offers.find((o) => o.id === params.get('offer')).service,
          'edit',
        )
      : '') +
    offer(null, 'review', 'review') +
    offer(null, 'filing', 'filing') +
    '</section>' +
    (data.attention.length
      ? '<section class="panel flow"><h3>Orders needing attention</h3>' +
        data.attention
          .map(
            (o) =>
              '<p>' +
              escape(serviceNames[o.service]) +
              ' · ' +
              escape(o.id) +
              ' · ' +
              escape(stateNames[o.state]) +
              '<br>' +
              escape(o.reason || '') +
              '</p>' +
              (o.state === 'attention' && o.service === 'filing' && o.intake_started && !o.remote_id
                ? form(
                    attrs('provider-form', 'recover_intake') + ' ' + attrs('id', o.id),
                    entry('intake_id', 'Existing Opaige intake ID', '', 'required') +
                      submit('Recover existing intake'),
                  )
                : !['attention', 'awaiting_funds', 'fee_due', 'reconciling'].includes(o.state)
                  ? ''
                  : form(
                      attrs('provider-form', 'recheck') + ' ' + attrs('id', o.id),
                      submit('Check existing order', 'button-outline'),
                    )),
          )
          .join('') +
        '</section>'
      : '') +
    (data.refunds?.length
      ? '<section class="panel flow"><h3>Refunds to reconcile in Bachs</h3>' +
        data.refunds
          .map(
            (r) =>
              '<p>' + escape(r.reference) + ' · ' + escape(r.state) + '<br>Order ' + escape(r.order_id) + '</p>',
          )
          .join('') +
        '</section>'
      : '') +
    '</div>'
  );
}
export function matchPage({ answers: a, matches }) {
  const k = 'profile-match-';
  const formBody =
    field(
      'Country of residence',
      k + 'residence',
      countryPicker(k + 'residence', countryOptions, a.residence ? [a.residence] : [], 'Choose a country'),
    ) +
    choices(
      k + 'tripPurpose',
      'Main travel purpose',
      [
        ['', 'Unspecified'],
        ['tourism', 'Tourism'],
        ['business_visitor', 'Business visit'],
        ['family_visit', 'Family visit'],
        ['study', 'Study'],
        ['employment', 'Work'],
        ['transit', 'Transit'],
      ],
      a.tripPurpose || '',
    ) +
    [
      ['age', 'Age in years'],
      ['stayDays', 'Planned stay in days'],
      ['dependants', 'Accompanying dependants'],
      ['points', 'Points for the route you are checking'],
    ]
      .map(([key, label]) => entry(k + key, label, a[key], 'type="number" min="0"'))
      .join('') +
    [
      ['offer', 'Do you have a job offer?'],
      ['admission', 'Do you have an admission letter?'],
      ['sponsorship', 'Do you have a sponsor?'],
    ]
      .map(([key, label]) =>
        choices(
          k + key,
          label,
          [
            ['', 'Unspecified'],
            ['Yes', 'Yes'],
            ['No', 'No'],
          ],
          a[key] || '',
        ),
      )
      .join('');
  return (
    '<section class="panel flow"><h2>Pathway matches</h2><p>We compare your saved passports and answers with the conditions on file. The issuing authority decides eligibility.</p>' +
    sidePanel(
      'Update matching details',
      form('data-match-profile ' + attrs('prefix', k), formBody + submit('Update matches')),
    ) +
    ['Matches listed conditions', 'More information needed', 'Does not match']
      .map((state) => {
        const group = matches.filter((m) => m.state === state);
        return sidePanel(
          state + ' (' + group.length + ')',
          group.length
            ? group
                .map(
                  (m) =>
                    '<p><a href="#/pathway/' +
                    escape(m.id) +
                    '">' +
                    escape(m.country + ' · ' + m.title) +
                    '</a><br>' +
                    escape(
                      m.conditions
                        .map(
                          (c) =>
                            c.label + ' (' + { met: 'met', unknown: 'unconfirmed', unmet: 'unmet' }[c.state] + ')',
                        )
                        .join(', '),
                    ) +
                    (Object.entries(m.estimate?.totals || {}).length
                      ? '<br>Known fees for your party · ' +
                        escape(
                          Object.entries(m.estimate.totals)
                            .map(([currency, sum]) => currency + ' ' + sum)
                            .join(', '),
                        )
                      : '') +
                    (m.estimate?.missing?.length
                      ? '<br>Unconfirmed charges · ' + escape(m.estimate.missing.join(', '))
                      : '') +
                    '</p>',
                )
                .join('')
            : '<p>No pathways in this group.</p>',
        );
      })
      .join('') +
    '</section>'
  );
}
const country = (k, key, label, current = '') =>
  field(label, k + key, countryPicker(k + key, countryOptions, current ? [current] : [], 'Choose a country'));
function reviewReport(r) {
  if (!r) return '';
  const description = (v) =>
    typeof v === 'string'
      ? v
      : Array.isArray(v)
        ? v.map(description).filter(Boolean).join(', ')
        : (v?.name ?? v?.label ?? v?.title ?? '');
  return (
    (typeof r.summary === 'string' ? '<p>' + escape(r.summary) + '</p>' : '') +
    (r.reference ? '<p>Government reference ' + escape(r.reference) + '</p>' : '') +
    (typeof r.next === 'string' ? '<p>' + escape(r.next) + '</p>' : '') +
    ['present', 'missing']
      .map((s) => {
        const value = description(r.completeness?.[s] ?? r.documents?.[s]);
        return value ? '<p>' + s[0].toUpperCase() + s.slice(1) + ' documents · ' + escape(value) + '</p>' : '';
      })
      .join('') +
    (r.findings || [])
      .map((f) =>
        sidePanel(
          escape((f.severity || 'Finding') + ' · ' + f.title),
          '<p>' +
            escape(f.why) +
            '</p><p>' +
            escape(f.fix) +
            '</p>' +
            (f.evidence || [])
              .map(
                (e) =>
                  '<p>' +
                  escape((e.file || 'Combined file') + ', page ' + (e.localPage ?? e.page)) +
                  '<br>' +
                  escape(e.text || '') +
                  '</p>',
              )
              .join(''),
        ),
      )
      .join('') +
    (r.unread || [])
      .map(
        (e) =>
          '<p>Could not read ' +
          escape(e.file || 'combined file') +
          ', page ' +
          escape(e.localPage ?? e.page) +
          '.</p>',
      )
      .join('')
  );
}
export function servicesPanel({ options, orders }, documents, passport) {
  const files = [...new Map<string, any>(documents.map((d) => [d.id, d])).values()];
  const open = (s) =>
    orders.some(
      (o) =>
        o.service === s &&
        !['complete', 'refunded', 'refunding', 'refund_failed', 'expired', 'stale'].includes(o.state),
    );
  const offers = options
    .filter(
      (o) =>
        !open(o.service) &&
        !(
          o.service === 'filing' &&
          orders.some((order) => order.service === 'filing' && order.state === 'complete')
        ),
    )
    .map((o) => {
      const k = 'request-' + o.service + '-',
        isFiling = o.service === 'filing',
        provider = o.service !== 'staff';
      if (!isFiling && !files.length)
        return '<p>Attach a document to request ' + escape(serviceNames[o.service].toLowerCase()) + '.</p>';
      const selection = isFiling
        ? entry(k + 'name', 'Full name as shown on passport', '', 'required') +
          country(k, 'nationality', 'Passport nationality', passport) +
          dateField(k + 'depart', '', 'Departure date') +
          dateField(k + 'returnDate', '', 'Return date')
        : '<fieldset class="flow"><legend>Files to share</legend>' +
          files
            .map(
              (d) =>
                '<label class="row">' +
                checkbox('name="' + k + 'files" value="' + escape(d.id) + '"') +
                escape(d.name) +
                '</label>',
            )
            .join('') +
          '</fieldset>';
      return sidePanel(
        serviceNames[o.service] + ' · ' + o.currency + ' ' + o.total,
        form(
          attrs('service-form', 'quote') + ' ' + attrs('offer', o.id) + ' ' + attrs('prefix', k),
          selection +
            (provider
              ? choices(
                  k + 'purpose',
                  'Purpose of travel',
                  options(
                    isFiling
                      ? ['tourism', 'business', 'family', 'friends']
                      : ['tourism', 'business', 'family', 'study', 'transit'],
                  ),
                  'tourism',
                )
              : '') +
            (o.service === 'review' ? country(k, 'from', 'Where will you apply from?') : '') +
            tick(
              k + 'consent',
              isFiling
                ? 'I authorise Opaige to prepare and submit this application after I complete its declaration.'
                : 'I agree to share the selected files with ' +
                    (provider ? 'Opaige' : 'the VisaCompass review team') +
                    ' for this review.',
              false,
              true,
            ) +
            submit('Check price'),
        ),
      );
    })
    .join('');
  const history = orders
    .map((o) => {
      const q = o.price,
        waiting = ['quoted', 'checkout'].includes(o.state);
      const extra =
        o.state === 'extra_fee' && !open('difference')
          ? form(
              attrs('service-form', 'quote') + ' ' + attrs('offer', 'difference-' + o.id),
              submit('Review government fee difference'),
            )
          : '';
      const pay = waiting
        ? form(
            attrs('service-form', 'pay') + ' ' + attrs('id', o.id),
            submit('Accept ' + q.currency + ' ' + q.total + ' and pay with Bachs'),
          ) +
          form(attrs('service-form', 'cancel') + ' ' + attrs('id', o.id), submit('Cancel quote', 'button-outline'))
        : '';
      return (
        '<section class="flow" tabindex="-1" data-order-summary="' +
        escape(o.id) +
        '"><h4>' +
        escape(serviceNames[o.service]) +
        ' · ' +
        escape(stateNames[o.state] || o.state) +
        '</h4>' +
        (waiting && o.files?.length ? '<p>Files to share · ' + escape(o.files.join(', ')) + '</p>' : '') +
        '<dl class="visa-facts"><div><dt>Service fee</dt><dd>' +
        cost(q.currency, q.serviceFee) +
        '</dd></div>' +
        (['filing', 'difference'].includes(o.service)
          ? '<div><dt>Government fee at cost</dt><dd>' + cost(q.currency, q.government) + '</dd></div>'
          : '') +
        '<div><dt>Total</dt><dd>' +
        cost(q.currency, q.total) +
        '</dd></div></dl>' +
        extra +
        pay +
        (o.reason ? '<p>' + escape(o.reason) + '</p>' : '') +
        (o.action_url
          ? '<a class="button" href="' +
            escape(o.action_url) +
            '" target="_blank" rel="noopener noreferrer">Continue with the filing provider</a>'
          : '') +
        reviewReport(o.result) +
        '</section>'
      );
    })
    .join('');
  return (
    '<section class="panel flow"><h3>Application services</h3>' +
    history +
    offers +
    (!offers && !history ? '<p>Paid services are currently unavailable for this pathway.</p>' : '') +
    '</section>'
  );
}
export async function saveVisaForm(form, fields, api, planId) {
  const prefix = form.dataset.prefix || '',
    values: any = {};
  for (const [key, value] of fields) values[key.slice(prefix.length)] = value;
  if (form.dataset.providerForm) {
    const d = form.dataset;
    const [provider, external] = values.record ? JSON.parse(values.record) : [d.provider, d.external];
    await api('/admin/providers', {
      method: 'POST',
      data: {
        ...values,
        action: d.providerForm,
        id: d.id,
        service: d.service,
        provider,
        external_id: external,
        markup_mode: values.mode,
        enabled: fields.has(prefix + 'enabled'),
        ttl_days: values.ttl_days || 2,
        expires: values.expires ? values.expires + 'T23:59:59.999Z' : undefined,
      },
    });
  } else if (form.hasAttribute('data-match-profile'))
    await api('/profile/matches', { method: 'PUT', data: values });
  else if (form.dataset.serviceForm) {
    const data = {
      ...values,
      action: form.dataset.serviceForm,
      id: form.dataset.id,
      offer: form.dataset.offer,
      files: fields.getAll(prefix + 'files'),
      consent: fields.has(prefix + 'consent'),
      accepted: form.dataset.serviceForm === 'pay',
    };
    const result = await api('/plans/' + planId + '/services', { method: 'POST', data });
    if (result.url) location.assign(result.url);
    if (result.id) form.dataset.createdOrder = result.id;
  } else return false;
  return true;
}
