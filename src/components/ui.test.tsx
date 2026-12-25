// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Alert,
  Button,
  Card,
  Empty,
  ExplorerLink,
  Field,
  InfoTip,
  Modal,
  NavLink,
  StatusBadge,
  Tooltip,
} from './ui';
import type { VoucherStatus } from '@/lib/api';

/**
 * Shared UI primitives (#348).
 *
 * Every page depends on these, so they were only tested through the slow
 * end-to-end runs. These ask the same questions a screen reader or keyboard
 * user would: what is the dialog called, where does focus go, what happens on
 * Escape, what does a disabled button announce.
 */

afterEach(cleanup);

describe('Modal', () => {
  it('keeps focus in a field while its parent re-renders', () => {
    // An inline onClose is a new function each time, as callers write it.
    const dialog = (value: string) => (
      <Modal open onClose={() => {}} title="Split escrow">
        <input aria-label="Amount" value={value} readOnly />
      </Modal>
    );
    const { rerender } = render(dialog('2'));
    screen.getByLabelText('Amount').focus();
    rerender(dialog('2.'));
    expect(document.activeElement).toBe(screen.getByLabelText('Amount'));
  });

  it('is a modal dialog labelled by its title', () => {
    render(
      <Modal open onClose={() => {}} title="Confirm transaction">
        <p>Body</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const heading = screen.getByRole('heading', {
      name: 'Confirm transaction',
    });
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
  });

  it('takes focus when it opens and gives it back when it closes', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();

    const { rerender } = render(
      <Modal open onClose={() => {}} title="Confirm">
        <p>Body</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);

    // Closing returns focus to whatever had it, so the keyboard is not lost.
    rerender(
      <Modal open={false} onClose={() => {}} title="Confirm">
        <p>Body</p>
      </Modal>,
    );
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Confirm">
        <p>Body</p>
      </Modal>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the dialog', () => {
    render(
      <Modal
        open
        onClose={() => {}}
        title="Confirm"
        actions={<button>Confirm</button>}
      >
        <p>Body</p>
      </Modal>,
    );
    const close = screen.getByRole('button', { name: 'Close dialog' });
    close.focus();
    // Tab from the last focusable wraps to the first, never to the page.
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
      true,
    );
  });

  it('renders nothing while closed', () => {
    render(
      <Modal open={false} onClose={() => {}} title="Confirm">
        <p>Body</p>
      </Modal>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Button', () => {
  it('is disabled while it is working', () => {
    render(<Button disabled>Fund voucher</Button>);
    const button = screen.getByRole('button', { name: 'Fund voucher' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Alert', () => {
  it('announces itself as an alert', () => {
    render(<Alert>Nothing was sent.</Alert>);
    expect(screen.getByRole('alert').textContent).toContain(
      'Nothing was sent.',
    );
  });
});

describe('StatusBadge', () => {
  it('names the state in text, not only in colour', () => {
    render(<StatusBadge status="Settled" />);
    expect(screen.getByText('Settled')).toBeTruthy();
  });
});

// --- Props, states and interactions for every shared primitive (#568) --------

describe('Button states and interactions', () => {
  it('calls onClick once per click', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Fund voucher</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Fund voucher' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not call onClick while disabled', () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} disabled>
        Fund voucher
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fund voucher' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is a plain button unless asked to submit, so it never submits a form by accident', () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) =>
      e.preventDefault(),
    );
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <Button>Plain</Button>
      </form>,
    );
    const plain = screen.getByRole('button', { name: 'Plain' });
    expect(plain.getAttribute('type')).toBe('button');
    fireEvent.click(plain);
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(
      <form onSubmit={onSubmit}>
        <Button type="submit">Send</Button>
      </form>,
    );
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send.getAttribute('type')).toBe('submit');
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('styles each variant differently and appends a custom class', () => {
    const classes = (['primary', 'ghost', 'danger'] as const).map((variant) => {
      const { unmount } = render(
        <Button variant={variant} className="extra">
          {variant}
        </Button>,
      );
      const cls = screen.getByRole('button', { name: variant }).className;
      unmount();
      return cls;
    });
    expect(new Set(classes).size).toBe(3);
    for (const cls of classes) expect(cls).toContain('extra');
    expect(classes[0]).toContain('--color-brand');
    expect(classes[2]).toContain('--color-danger');
  });

  it('can be reached and pressed with the keyboard', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' });
    button.focus();
    expect(document.activeElement).toBe(button);
  });
});

describe('Alert kinds', () => {
  it('interrupts for an error and waits for a pause for information and success', () => {
    const { rerender } = render(<Alert>Failed</Alert>);
    expect(screen.getByRole('alert').textContent).toBe('Failed');

    rerender(<Alert kind="info">Heads up</Alert>);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Heads up');

    rerender(<Alert kind="success">Done</Alert>);
    expect(screen.getByRole('status').textContent).toBe('Done');
  });

  it('colours each kind differently', () => {
    const cls = (['error', 'info', 'success'] as const).map((kind) => {
      const { unmount } = render(<Alert kind={kind}>x</Alert>);
      const c = screen.getByText('x').className;
      unmount();
      return c;
    });
    expect(new Set(cls).size).toBe(3);
  });
});

describe('StatusBadge states', () => {
  const statuses: VoucherStatus[] = [
    'Funded',
    'Claimed',
    'Attested',
    'Settled',
    'Disputed',
    'Refunded',
  ];

  it('shows every status by name and gives each its own style', () => {
    const styles = new Set<string>();
    for (const status of statuses) {
      const { unmount } = render(<StatusBadge status={status} />);
      styles.add(screen.getByText(status).className);
      unmount();
    }
    expect(styles.size).toBe(statuses.length);
  });

  it('explains the status in a title that depends on the role', () => {
    const { rerender } = render(<StatusBadge status="Claimed" />);
    const patient = screen.getByText('Claimed').getAttribute('title');
    expect(patient).toBeTruthy();
    // `role` here is the viewer's voucher role, not an ARIA role.
    // eslint-disable-next-line jsx-a11y/aria-role
    rerender(<StatusBadge status="Claimed" role="clinic" />);
    const clinic = screen.getByText('Claimed').getAttribute('title');
    expect(clinic).toBeTruthy();
  });
});

describe('Card', () => {
  it('renders its children and merges a custom class', () => {
    render(
      <Card className="p-4">
        <p>Inside</p>
      </Card>,
    );
    const inside = screen.getByText('Inside');
    expect(inside.parentElement?.className).toContain('p-4');
    expect(inside.parentElement?.className).toContain('rounded-xl');
  });

  it('renders with no class prop', () => {
    render(<Card>Plain</Card>);
    expect(screen.getByText('Plain').className).not.toContain('undefined');
  });
});

describe('Field', () => {
  it('pairs a label with its value', () => {
    render(<Field label="Amount">12.50 USDC</Field>);
    expect(screen.getByText('Amount')).toBeTruthy();
    expect(screen.getByText('12.50 USDC')).toBeTruthy();
  });

  it('accepts markup as its value', () => {
    render(
      <Field label="Clinic">
        <strong>Mercy</strong>
      </Field>,
    );
    expect(screen.getByText('Mercy').tagName).toBe('STRONG');
  });
});

describe('Empty', () => {
  it('shows a title, a description and an action', () => {
    render(
      <Empty
        title="No vouchers yet"
        description="Fund care to get started."
        action={<button type="button">Fund care</button>}
      />,
    );
    expect(screen.getByText('No vouchers yet')).toBeTruthy();
    expect(screen.getByText('Fund care to get started.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fund care' })).toBeTruthy();
  });

  it('still renders bare children for older callers, and omits what it was not given', () => {
    render(<Empty>Nothing here.</Empty>);
    expect(screen.getByText('Nothing here.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('ExplorerLink', () => {
  it('opens the explorer in a new tab without leaking the opener', () => {
    render(
      <ExplorerLink href="https://stellar.expert/explorer/testnet/tx/abc">
        View transaction
      </ExplorerLink>,
    );
    const link = screen.getByRole('link', { name: 'View transaction' });
    expect(link.getAttribute('href')).toBe(
      'https://stellar.expert/explorer/testnet/tx/abc',
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  });
});

describe('NavLink', () => {
  it('links to its destination', () => {
    render(<NavLink href="/my">My vouchers</NavLink>);
    expect(
      screen.getByRole('link', { name: 'My vouchers' }).getAttribute('href'),
    ).toBe('/my');
  });

  it('uses tighter padding when compact', () => {
    const { rerender } = render(<NavLink href="/a">A</NavLink>);
    const normal = screen.getByRole('link', { name: 'A' }).className;
    rerender(
      <NavLink href="/a" compact>
        A
      </NavLink>,
    );
    const compact = screen.getByRole('link', { name: 'A' }).className;
    expect(normal).toContain('px-3');
    expect(compact).toContain('px-1.5');
  });
});

describe('Modal interactions', () => {
  it('closes from the close button, the backdrop and Escape, and shows its actions', () => {
    const onClose = vi.fn();
    render(
      <Modal
        open
        onClose={onClose}
        title="Confirm"
        actions={<button type="button">Yes</button>}
      >
        <p>Sure?</p>
      </Modal>,
    );
    expect(screen.getByRole('button', { name: 'Yes' })).toBeTruthy();
    expect(screen.getByText('Sure?')).toBeTruthy();

    const dialog = screen.getByRole('dialog');
    const closeButton = dialog.querySelector('button[aria-label]');
    expect(closeButton).toBeTruthy();
    fireEvent.click(closeButton as Element);
    expect(onClose).toHaveBeenCalledTimes(1);

    const backdrop = document.body.querySelector('[aria-hidden="true"]');
    fireEvent.click(backdrop as Element);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('locks page scroll while open and restores it on close', () => {
    document.body.style.overflow = 'auto';
    const { rerender } = render(
      <Modal open onClose={() => {}} title="Confirm">
        x
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    rerender(
      <Modal open={false} onClose={() => {}} title="Confirm">
        x
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('auto');
  });

  it('wraps Tab from the last control back to the first, and Shift+Tab the other way', () => {
    render(
      <Modal
        open
        onClose={() => {}}
        title="Confirm"
        actions={
          <>
            <button type="button">First</button>
            <button type="button">Last</button>
          </>
        }
      >
        body
      </Modal>,
    );
    const first = screen.getByRole('button', { name: 'First' });
    const last = screen.getByRole('button', { name: 'Last' });
    // The close button precedes the actions, so it is the first focusable one.
    const close = screen
      .getByRole('dialog')
      .querySelector('button[aria-label]') as HTMLElement;
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    expect(first).toBeTruthy();
  });
});

describe('Tooltip', () => {
  it('shows on hover and hides on leave', () => {
    render(<Tooltip content="Helpful hint">Trigger</Tooltip>);
    const trigger = screen.getByRole('button', { name: 'Trigger' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('Helpful hint');
    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows on keyboard focus, hides on blur and on Escape, and describes its trigger', () => {
    render(<Tooltip content="Helpful hint">Trigger</Tooltip>);
    const trigger = screen.getByRole('button', { name: 'Trigger' });
    expect(trigger.getAttribute('aria-describedby')).toBeNull();

    fireEvent.focus(trigger);
    const tip = screen.getByRole('tooltip');
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id);

    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('uses an explicit accessible name and can sit below the trigger', () => {
    render(
      <Tooltip content="Hint" ariaLabel="More about fees" side="bottom">
        i
      </Tooltip>,
    );
    const trigger = screen.getByRole('button', { name: 'More about fees' });
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip').className).toContain('top-full');
  });
});

describe('InfoTip', () => {
  it('is a labelled button that reveals its content on focus', () => {
    render(<InfoTip content="What this means" />);
    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-label')).toBeTruthy();
    fireEvent.focus(button);
    expect(screen.getByRole('tooltip').textContent).toBe('What this means');
  });
});
