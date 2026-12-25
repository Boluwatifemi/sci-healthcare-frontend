// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CheckboxField, SelectField, TextAreaField, TextInput } from './Form';

afterEach(cleanup);

function descriptionOf(element: HTMLElement): string | null {
  const id = element.getAttribute('aria-describedby');
  if (!id) return null;
  return document.getElementById(id)?.textContent ?? null;
}

describe('shared form components (#574)', () => {
  it('links a label, hint and error to the input', () => {
    const { rerender } = render(
      <TextInput
        label="Patient reference"
        hint="The reference the funder gave you."
        value=""
        onChange={() => {}}
      />,
    );
    const input = screen.getByLabelText('Patient reference');
    expect(descriptionOf(input)).toBe('The reference the funder gave you.');

    rerender(
      <TextInput
        label="Patient reference"
        error="Enter a reference."
        value=""
        onChange={() => {}}
      />,
    );
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(descriptionOf(input)).toBe('Enter a reference.');
    expect(screen.getByText('Enter a reference.').className).toContain(
      'text-red-600',
    );
  });

  it('renders an input group action beside the field', () => {
    render(
      <TextInput
        label="Secret key"
        value=""
        onChange={() => {}}
        action={<button type="button">Generate</button>}
      />,
    );
    expect(screen.getByLabelText('Secret key')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Generate' })).toBeTruthy();
  });

  it('supports selects with options and validation errors', () => {
    render(
      <SelectField
        label="Expiry"
        value="30"
        onChange={() => {}}
        error="Choose an expiry."
        options={[
          { value: '30', label: '30 days' },
          { value: 'custom', label: 'Custom date' },
        ]}
      />,
    );
    const select = screen.getByLabelText('Expiry');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('option', { name: '30 days' })).toBeTruthy();
  });

  it('supports textareas', () => {
    render(
      <TextAreaField
        label="Staff note"
        value=""
        onChange={() => {}}
        hint="Stored only on this device."
      />,
    );
    expect(descriptionOf(screen.getByLabelText('Staff note'))).toBe(
      'Stored only on this device.',
    );
  });

  it('supports checkboxes with hints', () => {
    render(
      <CheckboxField
        label="Request sponsored fees"
        checked={false}
        onChange={() => {}}
        hint="Testnet only."
      />,
    );
    expect(descriptionOf(screen.getByLabelText('Request sponsored fees'))).toBe(
      'Testnet only.',
    );
  });
});
