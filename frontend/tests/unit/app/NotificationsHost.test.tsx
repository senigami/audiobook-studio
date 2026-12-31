import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NotificationsHost } from '@/app/NotificationsHost';

describe('NotificationsHost', () => {
  it('carries the classes its placement and touch target rules hang on', () => {
    render(
      <NotificationsHost
        confirmConfig={null}
        onDismissConfirm={vi.fn()}
        onDismissToast={vi.fn()}
        toasts={[{ id: 1, message: 'Cue removed', visible: true, action: { label: 'Undo', onClick: vi.fn() } }]}
      />,
    );
    expect(screen.getByTestId('toast-stack')).toHaveClass('toast-stack');
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveClass('toast-stack__action');
  });
});
