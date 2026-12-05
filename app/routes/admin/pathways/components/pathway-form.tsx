import { PendingForm as Form } from '@/components/ui.tsx';
import { purposes } from '@shared/visa-providers.ts';
import { CountryPicker } from '@/components/countries.ts';
import { Icon } from '@/components/icon.tsx';
import { ImageField } from '@/components/image-field.tsx';
import { Tab, Tabs } from '@/components/tabs.tsx';
import {
  Button,
  Checkbox,
  ErrorMessage,
  Field,
  Input,
  JsonForm,
  Modal,
  PageHead,
  Select,
  TextArea,
} from '@/components/ui.tsx';
import { type action, type loader } from '@/routes/admin/pathways/form.server.tsx';
import { documentTags } from '@shared/document-tags.ts';
import type { Pathway } from '@shared/domain.ts';
import { factGroups } from '@shared/pathway-facts.ts';
import type { ChecklistItem } from '@shared/types.ts';
import { useState } from 'react';
import { Link, useActionData, useLoaderData, useNavigation } from 'react-router';

export default function PathwayEditor() {
  const item: Partial<Pathway> = useLoaderData<typeof loader>() || {};
  const error = useActionData<typeof action>() as any;
  const navigation = useNavigation();
  const [requirements, setRequirements] = useState<ChecklistItem[]>(
    item.requirements || [],
  );
  const [editingStep, setEditingStep] = useState<ChecklistItem | null>(null);
  return (
    <div className="pathway-editor">
      <Link className="back" to="/admin/pathways">
        <Icon name="back" />
        Back to pathways
      </Link>
      <PageHead title={item.id ? 'Edit pathway' : 'New pathway'} />
      <Form method="post" className="flow">
        <input type="hidden" name="revision" value={item.revision || 0} />
        <input type="hidden" name="requirements" value={JSON.stringify(requirements)} />
        <ErrorMessage message={error?.error} />
        <Tabs label="Pathway sections">
          <Tab label="Details">
            <div className="fields">
              <Field label="Title">
                <Input
                  name="title"
                  defaultValue={item.title || ''}
                  required
                  maxLength={100}
                />
              </Field>
              <Field label="Destination">
                <CountryPicker
                  name="country_code"
                  defaultValue={item.country_code || ''}
                />
              </Field>
              <Field label="Purpose">
                <Select
                  name="category"
                  defaultValue={item.category || 'Study'}
                  options={purposes.map((c) => [c, c])}
                />
              </Field>
              <ImageField
                name="card_image"
                label={item.image_id ? 'Replace card image' : 'Card image'}
                width={768}
                height={512}
              />
              <Field label="Summary">
                <TextArea
                  name="summary"
                  defaultValue={item.summary || ''}
                  maxLength={400}
                  required
                />
              </Field>
              <Field label="Eligibility">
                <TextArea
                  name="eligibility"
                  defaultValue={item.eligibility || ''}
                  maxLength={1200}
                  required
                />
              </Field>
              <Field label="Listed passport countries">
                <CountryPicker
                  name="passport_countries"
                  multiple
                  defaultValue={item.passport_countries || []}
                  placeholder="All passports, unless restricted"
                />
              </Field>
              <Field label="Fee notes">
                <TextArea name="fees" defaultValue={item.fees || ''} maxLength={300} />
              </Field>
              <Field label="Processing time">
                <TextArea
                  name="timing"
                  defaultValue={item.timing || ''}
                  maxLength={300}
                />
              </Field>
            </div>
          </Tab>
          {factGroups.map(([label, fields]) => (
            <Tab key={label} label={label}>
              <div className="fields">
                {fields.map(([key, label, type]) => (
                  <Field key={key} label={label}>
                    <input
                      type="hidden"
                      name={'type-' + key}
                      value={Array.isArray(type) ? 'choice' : type}
                    />
                    {Array.isArray(type) || type === 'currency' ? (
                      <Select
                        name={'fact-' + key}
                        defaultValue={String(item.facts?.[key] ?? '')}
                        searchable={type === 'currency'}
                        options={[
                          ['', 'Not specified'],
                          ...(Array.isArray(type)
                            ? type
                            : Intl.supportedValuesOf('currency')
                          ).map((v) => [v, v] as const),
                        ]}
                      />
                    ) : (
                      <Input
                        name={'fact-' + key}
                        defaultValue={String(item.facts?.[key] ?? '')}
                        type="number"
                        step={type === 'integer' ? '1' : 'any'}
                        min={0}
                      />
                    )}
                  </Field>
                ))}
              </div>
            </Tab>
          ))}
          <Tab label="Checklist">
            <div className="row between">
              <h2>Preparation checklist</h2>
              <Button
                className="button button-outline"
                disabled={requirements.length >= 15}
                onClick={() =>
                  setEditingStep({
                    id: crypto.randomUUID(),
                    label: '',
                    detail: '',
                    document: false,
                    passport_countries: [],
                  })
                }
              >
                Add checklist item
              </Button>
            </div>
            <ol className="files">
              {requirements.length ? (
                requirements.map((step) => (
                  <li key={step.id} className="row between">
                    <div>
                      <strong>{step.label}</strong>
                      <p>{step.detail}</p>
                      {step.passport_countries?.length ? (
                        <p className="muted">
                          For passports from {step.passport_countries.join(', ')}.
                        </p>
                      ) : null}
                      <small>
                        {step.document
                          ? Object.entries(documentTags).find(
                              ([key]) => key === step.documentTag,
                            )?.[1] || 'Document needed'
                          : 'No document needed'}
                      </small>
                    </div>
                    <div className="row">
                      <Button
                        className="button button-outline"
                        onClick={() => setEditingStep(step)}
                      >
                        Edit
                      </Button>
                      <Button
                        className="button button-outline"
                        onClick={() =>
                          setRequirements(
                            requirements.filter((item) => item.id !== step.id),
                          )
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                ))
              ) : (
                <li>No checklist items yet.</li>
              )}
            </ol>
          </Tab>
          <Tab label="Publication">
            <div className="fields">
              <Field label="Official source">
                <Input
                  name="source"
                  type="url"
                  required
                  defaultValue={item.source || ''}
                  maxLength={600}
                />
              </Field>
              <Field label="Source review date">
                <Input
                  name="reviewed_on"
                  type="date"
                  required
                  defaultValue={
                    item.reviewed_on || new Date().toISOString().slice(0, 10)
                  }
                />
              </Field>
              {item.id && (
                <Field label="Update note for saved applications">
                  <TextArea name="note" maxLength={500} />
                </Field>
              )}
              <Checkbox
                label="Publish in directory"
                name="published"
                defaultChecked={Boolean(item.published)}
              />
            </div>
          </Tab>
        </Tabs>
        <div className="row">
          <Button type="submit" disabled={navigation.state !== 'idle'}>
            Save pathway
          </Button>
          <Link className="button button-outline" to="/admin/pathways">
            Cancel
          </Link>
        </div>
      </Form>
      {item.id && (
        <div className="actions row">
          <JsonForm action={'/api/admin/pathways/' + item.id + '/human-review'}>
            <Button type="submit" className="button button-outline">
              Mark reviewed today
            </Button>
          </JsonForm>
          <JsonForm action={'/api/admin/pathways/' + item.id + '/archive'}>
            <Button type="submit" className="button button-danger">
              Archive pathway
            </Button>
          </JsonForm>
        </div>
      )}
      {editingStep && (
        <Modal
          title={
            requirements.some((step) => step.id === editingStep.id)
              ? 'Edit checklist item'
              : 'Add checklist item'
          }
          onClose={() => setEditingStep(null)}
        >
          <form
            className="flow"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const form = new FormData(event.currentTarget);
              const step: ChecklistItem = {
                id: editingStep.id,
                label: String(form.get('label')).trim(),
                detail: String(form.get('detail')).trim(),
                document: form.get('document') === 'on',
                documentTag: String(form.get('documentTag') || '') || undefined,
                passport_countries: form.getAll('step-passports').map(String),
              };
              setRequirements((items) =>
                items.some((item) => item.id === step.id)
                  ? items.map((item) => (item.id === step.id ? step : item))
                  : [...items, step],
              );
              setEditingStep(null);
            }}
          >
            <Field label="Item title">
              <Input
                name="label"
                defaultValue={editingStep.label}
                required
                maxLength={100}
              />
            </Field>
            <Field
              label="Applies to passport countries"
              hint="Leave blank when the step has no passport restriction."
            >
              <CountryPicker
                name="step-passports"
                multiple
                defaultValue={editingStep.passport_countries || []}
                placeholder="All pathway applicants"
              />
            </Field>
            <Field label="Instructions">
              <TextArea
                name="detail"
                defaultValue={editingStep.detail}
                required
                maxLength={500}
                rows={3}
              />
            </Field>
            <Checkbox
              name="document"
              label="This step needs a document"
              checked={editingStep.document}
              onChange={(event) =>
                setEditingStep({ ...editingStep, document: event.target.checked })
              }
            />
            {editingStep.document && (
              <Field label="Document type">
                <Select
                  name="documentTag"
                  defaultValue={editingStep.documentTag || ''}
                  options={[['', 'No tag'], ...Object.entries(documentTags)]}
                />
              </Field>
            )}
            <Button type="submit">Save item</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}
