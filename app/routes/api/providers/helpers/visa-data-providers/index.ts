import { GovUk } from './gov-uk.ts';
import { NomadTerminal } from './nomad-terminal.ts';
import type { Env } from '@workers/env.ts';
import { ImmigrationOK } from './immigration-ok.ts';
import { Sherpa } from './sherpa.ts';
import type { VisaCatalogueProvider } from './visa-catalogue-provider.ts';

const catalogueProviders: Record<string, (env: Env) => VisaCatalogueProvider> = {
  govuk: () => new GovUk(),
  nomadterminal: () => new NomadTerminal(),
  immigrationok: (env) => new ImmigrationOK(env),
  sherpa: (env) => new Sherpa(env),
};

export const catalogueProviderIds = Object.keys(catalogueProviders);

export function createCatalogueProvider(id: string, env: Env): VisaCatalogueProvider {
  if (!Object.hasOwn(catalogueProviders, id)) {
    throw new Error('Unknown catalogue provider: ' + id);
  }
  return catalogueProviders[id](env);
}
