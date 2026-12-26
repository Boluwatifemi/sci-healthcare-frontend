// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { localIdentity } from '@/lib/beneficiary';

import { DeviceKeys } from './DeviceKeys';

const PATIENTS = 'sci:saved-patients';
const KEY = 'k'.repeat(43);

beforeEach(() => {
  localStorage.clear();
  localIdentity.lock();
});

afterEach(() => {
  cleanup();
  localIdentity.lock();
});

function summary() {
  return screen.getByTestId('device-keys-summary').textContent;
}

describe('DeviceKeys (#509)', () => {
  it('names the device and uses the name', () => {
    render(<DeviceKeys />);
    fireEvent.change(screen.getByLabelText('Device name'), {
      target: { value: 'Clinic tablet' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect(localStorage.getItem('sci:device-name')).toBe('Clinic tablet');
    expect(
      screen.getByRole('heading', {
        name: 'Patient keys saved on Clinic tablet',
      }),
    ).toBeTruthy();
  });

  it('has nothing to forget when no key is saved', () => {
    render(<DeviceKeys />);
    expect(summary()).toBe('No patient keys are saved here.');
    expect(
      screen.queryByRole('button', { name: 'Forget saved keys' }),
    ).toBeNull();
  });

  it('forgets the keys only after confirmation, and keeps the name', async () => {
    localStorage.setItem('sci:device-name', 'Clinic tablet');
    await localIdentity.save('Mum', 'patient-one', KEY);
    render(<DeviceKeys />);
    expect(summary()).toBe('1 patient key is saved here.');

    fireEvent.click(screen.getByRole('button', { name: 'Forget saved keys' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(localStorage.getItem(PATIENTS)).toContain('patient-one');

    fireEvent.click(screen.getByRole('button', { name: 'Forget saved keys' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forget keys' }));
    expect(localStorage.getItem(PATIENTS)).toBeNull();
    expect(summary()).toBe('No patient keys are saved here.');
    expect(localStorage.getItem('sci:device-name')).toBe('Clinic tablet');
  });

  it('forgets locked keys without the passphrase', async () => {
    await localIdentity.save('Mum', 'patient-one', KEY);
    await localIdentity.enableEncryption('correct horse battery');
    localIdentity.lock();
    render(<DeviceKeys />);
    expect(summary()).toContain('locked with a passphrase');

    fireEvent.click(screen.getByRole('button', { name: 'Forget saved keys' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forget keys' }));
    expect(localStorage.getItem(PATIENTS)).toBeNull();
  });
});
