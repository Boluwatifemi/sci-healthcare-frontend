import type { Meta, StoryObj } from '@storybook/nextjs';

import { Alert } from '../ui';

const meta = {
  title: 'UI/Alert',
  component: Alert,
  args: {
    kind: 'error',
    children: 'Something went wrong. Try again.',
  },
  argTypes: {
    kind: {
      control: 'select',
      options: ['error', 'info', 'success'],
    },
  },
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Error: Story = {
  args: {
    kind: 'error',
    children:
      'The dispute window is still open. Settlement unlocks once it closes.',
  },
};

export const Info: Story = {
  args: {
    kind: 'info',
    children: 'Heads up: the dispute window is still open.',
  },
};

export const Success: Story = {
  args: {
    kind: 'success',
    children: 'Payment released to the clinic.',
  },
};
