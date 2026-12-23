import type { Meta, StoryObj } from '@storybook/nextjs';

import { CheckboxField, SelectField, TextAreaField, TextInput } from './Form';
import { Button } from './ui';

const meta: Meta = {
  title: 'UI/Forms',
  parameters: {
    docs: {
      description: {
        component:
          'Shared form fields with labels, hints, validation errors and accessible ARIA wiring. See the Form usage guide for patterns and accessibility notes.',
      },
    },
  },
};

export default meta;

export const TextField: StoryObj = {
  render: () => (
    <TextInput
      label="Patient reference"
      placeholder="e.g. clinic card number"
      hint="The reference the funder gave the patient."
      value=""
      onChange={() => {}}
    />
  ),
};

export const ValidationError: StoryObj = {
  render: () => (
    <TextInput
      label="Amount (USDC)"
      value="0"
      onChange={() => {}}
      inputMode="decimal"
      error="Enter an amount of at least 3.00."
    />
  ),
};

export const InputGroup: StoryObj = {
  render: () => (
    <TextInput
      label="Secret key (32+ characters)"
      type="password"
      placeholder="stays on this device"
      value=""
      onChange={() => {}}
      hint="Used to derive an opaque reference. Never sent anywhere."
      action={
        <Button variant="ghost" onClick={() => {}}>
          Generate
        </Button>
      }
    />
  ),
};

export const Select: StoryObj = {
  render: () => (
    <SelectField
      label="Patient must attend within"
      value="30"
      onChange={() => {}}
      options={[
        { value: '7', label: '7 days' },
        { value: '30', label: '30 days' },
        { value: 'custom', label: 'Custom date' },
      ]}
    />
  ),
};

export const TextArea: StoryObj = {
  render: () => (
    <TextAreaField
      label="Staff note"
      value=""
      onChange={() => {}}
      hint="Stored only on this device."
      placeholder="Patient called, coming Tuesday"
    />
  ),
};

export const Checkbox: StoryObj = {
  render: () => (
    <CheckboxField
      label="Request sponsored fees (first voucher)"
      checked={false}
      onChange={() => {}}
      hint="Testnet only: one voucher up to 100 USDC, with fees up to 1 XLM."
    />
  ),
};
