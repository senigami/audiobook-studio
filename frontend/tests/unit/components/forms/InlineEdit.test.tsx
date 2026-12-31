import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { InlineEdit } from '@/components/forms/InlineEdit';

describe('InlineEdit', () => {
  it('saves on blur', async () => {
    const onSave = vi.fn();
    render(<InlineEdit value="Original" onSave={onSave} />);
    
    fireEvent.click(screen.getByText('Original'));
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'Updated' } });
    fireEvent.blur(input);
    
    expect(onSave).toHaveBeenCalledWith('Updated');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('saves on Enter key', async () => {
    const onSave = vi.fn();
    render(<InlineEdit value="Original" onSave={onSave} />);
    
    fireEvent.click(screen.getByText('Original'));
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'Updated' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    
    expect(onSave).toHaveBeenCalledWith('Updated');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('cancels on Escape key', async () => {
    const onSave = vi.fn();
    render(<InlineEdit value="Original" onSave={onSave} />);
    
    fireEvent.click(screen.getByText('Original'));
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'Updated' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(await screen.findByText('Original')).toBeInTheDocument();
  });

  it('does not save if value has not changed', async () => {
    const onSave = vi.fn();
    render(<InlineEdit value="Same" onSave={onSave} />);
    
    fireEvent.click(screen.getByText('Same'));
    fireEvent.blur(await screen.findByRole('textbox'));
    
    expect(onSave).not.toHaveBeenCalled();
  });

  it('respects the disabled prop', () => {
    render(<InlineEdit value="Locked" onSave={() => {}} disabled={true} />);
    fireEvent.click(screen.getByText('Locked'));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
