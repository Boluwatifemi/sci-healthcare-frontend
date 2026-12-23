// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { MultiStepForm, type FormStep } from './MultiStepForm';

afterEach(cleanup);

function steps(validate?: FormStep['validate']): FormStep[] {
  return [
    { id: 'a', title: 'Patient', content: <p>first</p>, validate },
    { id: 'b', title: 'Review', content: <p>second</p> },
  ];
}

const bar = () => screen.getByRole('progressbar');

it('starts on step one with the progress bar at one of two', () => {
  render(<MultiStepForm steps={steps()} onSubmit={() => {}} />);
  expect(screen.getByText('first')).toBeTruthy();
  expect(bar().getAttribute('aria-valuenow')).toBe('1');
  expect(bar().getAttribute('aria-valuemax')).toBe('2');
  expect(screen.getByText('1. Patient').getAttribute('aria-current')).toBe(
    'step',
  );
});

it('blocks Next with the validation message and stays on the step', () => {
  render(
    <MultiStepForm steps={steps(() => 'Enter a name')} onSubmit={() => {}} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByRole('alert').textContent).toBe('Enter a name');
  expect(screen.getByText('first')).toBeTruthy();
});

it('moves forward, shows Submit on the last step, and goes back without validating', () => {
  const validate = vi.fn(() => null);
  const onSubmit = vi.fn();
  render(<MultiStepForm steps={steps(validate)} onSubmit={onSubmit} />);

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('second')).toBeTruthy();
  expect(bar().getAttribute('aria-valuenow')).toBe('2');
  expect(onSubmit).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByText('first')).toBeTruthy();
  expect(validate).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
});
