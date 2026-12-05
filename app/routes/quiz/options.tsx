// Shared by the form, request validation, and staff reporting.
export const quizSteps = [
  {
    key: 'purpose',
    title: 'What would you like to do abroad?',
    label: 'Purpose',
    options: [
      ['Study', 'Study'],
      ['Work', 'Work'],
      ['Digital nomad', 'Work remotely as a digital nomad'],
      ['Visit', 'Visit'],
      ['Residency', 'Settle long term'],
      ['Citizenship', 'Explore citizenship'],
      ['unsure', 'I’m still exploring'],
    ],
  },
  {
    key: 'countries',
    title: 'Where are you thinking of going?',
    label: 'Destinations',
    hint: 'Choose as many countries as you like.',
  },
  {
    key: 'timing',
    title: 'When would you like to go?',
    label: 'Timing',
    options: [
      ['soon', 'Within 3 months'],
      ['this-year', 'In 3 to 12 months'],
      ['later', 'More than a year from now'],
      ['unsure', 'I don’t have a date yet'],
    ],
  },
  {
    key: 'budget',
    title: 'How much do you expect to spend preparing your application?',
    label: 'Preparation budget',
    hint: 'Think about fees, translations and documents. Amounts are in US dollars.',
    options: [
      ['under-250', 'Under $250'],
      ['250-999', '$250 to $999'],
      ['1000-2499', '$1,000 to $2,499'],
      ['2500-plus', '$2,500 or more'],
      ['unsure', 'I don’t know yet'],
    ],
  },
];
