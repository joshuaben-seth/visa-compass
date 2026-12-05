export const purposes = [
  'Study',
  'Work',
  'Visit',
  'Digital nomad',
  'Residency',
  'Citizenship',
] as const;
export type VisaPurpose = (typeof purposes)[number];

export const providerDefinitions: Record<
  string,
  { name: string; description: string; purposes: readonly VisaPurpose[] }
> = {
  govuk: {
    name: 'GOV.UK',
    description:
      'Free official UK visitor, work and student guidance. No API key required.',
    purposes: ['Visit', 'Work', 'Study'],
  },
  nomadterminal: {
    name: 'Nomad Terminal',
    description:
      'Free digital nomad programme discovery. Imports need staff verification before publication. Data: Digital Nomad Visa Tracker by Nomad Terminal (CC BY 4.0).',
    purposes: ['Digital nomad'],
  },
  immigrationok: {
    name: 'ImmigrationOK',
    description: 'Work, study and residence pathways',
    purposes,
  },
  sherpa: {
    name: 'Sherpa',
    description: 'Visit visas and travel authorisations',
    purposes: ['Visit'],
  },
  opaige: {
    name: 'Opaige',
    description:
      'Document consistency checks and supported government filings. Requires a company API key and service offers.',
    purposes,
  },
};
