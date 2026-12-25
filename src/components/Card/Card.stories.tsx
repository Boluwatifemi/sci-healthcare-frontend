import type { Meta, StoryObj } from '@storybook/nextjs';

import { Card } from '../ui';

const meta = {
  title: 'UI/Card',
  component: Card,
  args: {
    children: 'Card content',
  },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    children: (
      <div className="space-y-2 p-5">
        <h3 className="text-base font-semibold">Outpatient consult</h3>
        <p className="text-sm text-[var(--color-ink-soft)]">
          Ikeja General Clinic · Lagos, Nigeria
        </p>
      </div>
    ),
  },
};

export const Padded: Story = {
  args: {
    className: 'p-5',
    children: (
      <div className="space-y-1">
        <p className="text-sm">Escrowed amount</p>
        <p className="mono text-lg font-semibold">$3.00</p>
      </div>
    ),
  },
};
