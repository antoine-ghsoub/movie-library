import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterChip } from '@/components/chips/FilterChip';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorState';
import { HttpNotice } from '@/components/feedback/HttpNotice';
import { Button } from '@/components/ui/button';
import { expectNoAxeViolations } from '@/test/axe';

describe('ConfirmDialog', () => {
  function setup(onConfirm: () => Promise<unknown> | void) {
    const user = userEvent.setup();
    render(
      <ConfirmDialog
        trigger={<Button>Delete film</Button>}
        title="Delete Alien?"
        description="It disappears from the catalog. An admin can restore it."
        confirmLabel="Delete film"
        destructive
        onConfirm={onConfirm}
      />,
    );
    return user;
  }

  it('asks first, runs the action, then returns focus to the trigger', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const user = setup(onConfirm);
    const trigger = screen.getByRole('button', { name: 'Delete film' });

    await user.click(trigger);
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Alien?' });
    expect(dialog).toHaveAccessibleDescription(/disappears from the catalog/);
    await expectNoAxeViolations(document.body);

    await user.click(screen.getByRole('button', { name: 'Delete film' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onConfirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('does nothing on cancel', async () => {
    const onConfirm = vi.fn();
    const user = setup(onConfirm);

    await user.click(screen.getByRole('button', { name: 'Delete film' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('stays open when the action fails', async () => {
    const user = setup(() => Promise.reject(new Error('Server error')));

    await user.click(screen.getByRole('button', { name: 'Delete film' }));
    await user.click(await screen.findByRole('button', { name: 'Delete film' }));

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete film' })).toBeEnabled();
  });
});

describe('FilterChip', () => {
  it('is a button named after the filter it removes', async () => {
    const onRemove = vi.fn();
    const user = userEvent.setup();
    render(<FilterChip label="Drama" onRemove={onRemove} />);

    await user.click(screen.getByRole('button', { name: 'Remove filter: Drama' }));

    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe('ErrorState', () => {
  it('is announced and offers a retry', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(<ErrorState title="Films could not load" onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Films could not load');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('HttpNotice', () => {
  it('warns about plain HTTP in the agreed words', () => {
    render(<HttpNotice />);
    expect(screen.getByRole('note')).toHaveTextContent(
      'This demo runs over plain HTTP. Use the demo passwords or a throwaway one, never a real password.',
    );
  });
});
