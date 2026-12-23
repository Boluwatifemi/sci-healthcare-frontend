import type { Meta, StoryObj } from '@storybook/nextjs';

import { Button } from '../ui';

const meta = {
  title: 'UI/Button',
  component: Button,
  args: {
    children: 'Fund care',
    variant: 'primary',
    disabled: false,
  },
  argTypes: {
    variant: {
      control: 'select',
      options: ['primary', 'ghost', 'danger'],
    },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  args: {
    variant: 'primary',
    children: 'Fund care',
  },
};

export const Ghost: Story = {
  args: {
    variant: 'ghost',
    children: 'Cancel',
  },
};

export const Danger: Story = {
  args: {
    variant: 'danger',
    children: 'Open dispute',
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
    children: 'Confirming…',
  },
};
