import { SidePanel } from '@/components/side-panel.tsx';
import { Button, Field, Input, JsonForm, Panel, Select } from '@/components/ui.tsx';
import { formatCurrency } from '@/lib/format.ts';
import type { reviewSettings } from '@db/schema.ts';

export function DocumentReviewPricing({
  settings,
}: {
  settings?: typeof reviewSettings.$inferSelect;
}) {
  return (
    <Panel className="flow">
      <h2>Document reviews</h2>
      <p>
        {settings?.fee
          ? formatCurrency(settings.fee, settings.currency) +
            ' per review' +
            (settings.repeatFee
              ? ' · ' +
                formatCurrency(settings.repeatFee, settings.currency) +
                ' per repeat review'
              : '')
          : 'New paid reviews are off.'}
      </p>
      <SidePanel title="Staff review price">
        <JsonForm action="/api/admin/billing/review-settings" method="PUT">
          <div className="fields">
            <Field
              label="Price per review"
              hint="Clear both prices to turn off new reviews. Open checkouts keep their price until expiry."
            >
              <Input
                name="fee"
                defaultValue={settings?.fee ?? ''}
                inputMode="decimal"
              />
            </Field>
            <Field
              label="Repeat review price"
              hint="Optional. Applies after a completed review on the same application. Leave blank to charge the standard price."
            >
              <Input
                name="repeatFee"
                defaultValue={settings?.repeatFee ?? ''}
                inputMode="decimal"
              />
            </Field>
            <Field label="Currency">
              <Select
                name="currency"
                defaultValue={settings?.currency ?? 'USD'}
                options={Intl.supportedValuesOf('currency').map((value) => [
                  value,
                  value,
                ])}
              />
            </Field>
          </div>
          <Button type="submit">Save review settings</Button>
        </JsonForm>
      </SidePanel>
    </Panel>
  );
}
