import type { Meta, StoryObj } from '@storybook/nextjs';

import { Button, Modal } from '../ui';

const meta = {
  title: 'UI/Modal',
  component: Modal,
  args: {
    open: true,
    onClose: () => {},
    title: 'Open dispute',
    children: null,
  },
} satisfies Meta<typeof Modal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenDispute: Story = {
  args: {
    title: 'Open dispute',
    children: (
      <p className="text-xs text-[var(--color-ink-soft)]">
        The clinic will not be paid while this is open. An administrator reviews
        it and returns the money to you or releases it to the clinic.
      </p>
    ),
    actions: (
      <>
        <Button variant="danger">Open dispute</Button>
        <Button variant="ghost">Cancel</Button>
      </>
    ),
  },
};

export const ConfirmCare: Story = {
  args: {
    title: 'Confirm care delivered',
    children: (
      <p className="text-xs text-[var(--color-ink-soft)]">
        Confirm only care you have actually verified. Confirming opens a dispute
        window, after which the clinic is paid.
      </p>
    ),
    actions: (
      <>
        <Button>Confirm</Button>
        <Button variant="ghost">Cancel</Button>
      </>
    ),
  },
};
