// Empty values mean the source has not established the answer.
const policy = ['Yes', 'No', 'Conditional'];
export const factGroups: [string, [string, string, string | string[]][]][] = [
  [
    'Application costs',
    [
      ['fee_amount', 'Base application fee', 'money'],
      ['fee_currency', 'Fee currency', 'currency'],
      ['funds_amount', 'Minimum proof of funds', 'money'],
      ['funds_currency', 'Funds currency', 'currency'],
      ['funds_basis', 'Funds assessment period', ['Per month', 'Per year', 'Per stay']],
    ],
  ],
  [
    'Timing and stay',
    [
      ['processing_min', 'Processing time from (days)', 'integer'],
      ['processing_max', 'Processing time up to (days)', 'integer'],
      ['stay_months', 'Maximum stay (months)', 'decimal'],
      ['entries', 'Number of entries', ['Single', 'Double', 'Multiple', 'Conditional']],
      ['extendable', 'Can be extended', policy],
      ['settlement', 'Route to settlement', policy],
    ],
  ],
  [
    'Eligibility and permissions',
    [
      ['sponsorship', 'Sponsor required', policy],
      ['offer', 'Job offer required', policy],
      ['admission', 'Admission letter required', policy],
      ['language', 'Language evidence required', policy],
      ['dependants', 'Dependants allowed', policy],
      ['work', 'Work permitted', policy],
      ['biometrics', 'Biometrics required', policy],
      ['insurance', 'Health insurance required', policy],
      ['police', 'Police clearance required', policy],
      ['points', 'Minimum qualifying points', 'integer'],
      ['qualification', 'Qualification evidence required', policy],
      [
        'apply_via',
        'Application channel',
        ['Online', 'In person', 'Online and in person', 'By post', 'Conditional'],
      ],
      ['age_min', 'Minimum age (years)', 'integer'],
      ['age_max', 'Maximum age (years)', 'integer'],
    ],
  ],
];
