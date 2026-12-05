import config from '../cloudflare.deploy.json' with { type: 'json' };

export const settings = config;
export const workerMetadata = {
  main_module: 'worker.js',
  compatibility_date: config.compatibilityDate,
  keep_bindings: ['plain_text', 'json', 'secret_text'],
  bindings: [
    { type: 'd1', name: 'DB', id: config.databaseId },
    { type: 'r2_bucket', name: 'DOCUMENTS', bucket_name: config.bucket },
    { type: 'durable_object_namespace', name: 'RESEARCH_JOBS', class_name: 'ResearchJob' },
    { type: 'durable_object_namespace', name: 'ACTION_LIMITS', class_name: 'ActionLimits' },
    { type: 'durable_object_namespace', name: 'VALIDATION_QUEUE', class_name: 'WeeklyValidation' },
    { type: 'plain_text', name: 'APP_ORIGIN', text: config.origin }
  ],
  observability: {
    enabled: true, head_sampling_rate: 0.1,
    logs: { enabled: true, invocation_logs: false, head_sampling_rate: 1 },
    traces: { enabled: true, head_sampling_rate: 0.05 }
  },
  placement: { mode: 'smart' }
};

export const firstDeployMigration = { new_tag: 'v1', steps: [{ new_sqlite_classes: ['ActionLimits', 'WeeklyValidation'] }] };
