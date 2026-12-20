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
  {
    capabilities: readonly string[];
    name: string;
    description: string;
    purposes: readonly VisaPurpose[];
  }
> = {
  govuk: {
    capabilities: ['Visa source'],
    name: 'GOV.UK',
    description:
      'Free official UK visitor, work and student guidance. No API key required.',
    purposes: ['Visit', 'Work', 'Study'],
  },
  nomadterminal: {
    capabilities: ['Visa source'],
    name: 'Nomad Terminal',
    description:
      'Free digital nomad programme discovery. Imports need staff verification before publication. Data: Digital Nomad Visa Tracker by Nomad Terminal (CC BY 4.0).',
    purposes: ['Digital nomad'],
  },
  immigrationok: {
    capabilities: ['Visa source'],
    name: 'ImmigrationOK',
    description: 'Work, study and residence pathways',
    purposes,
  },
  sherpa: {
    capabilities: ['Visa source'],
    name: 'Sherpa',
    description: 'Visit visas and travel authorisations',
    purposes: ['Visit'],
  },
  opaige: {
    capabilities: ['Document review', 'Government filing'],
    name: 'Opaige',
    description:
      'Staff can request a document check during a human review. Government filing requires a route offer.',
    purposes,
  },
};
