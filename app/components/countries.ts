import catalog from '@shared/countries.json';

export {
  CountryPicker,
  countryName as countryLabel,
  countryName,
  flag,
} from './ui.tsx';

export const countryOptions = catalog.map((country) => [country.code, country.name]);
