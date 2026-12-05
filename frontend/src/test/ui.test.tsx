import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Badge, Toggle, StatCard } from '../components/ui';

describe('UI components', () => {
  it('Toggle reflects state and fires onChange', () => {
    const fn = vi.fn();
    render(<Toggle on={false} onChange={fn} />);
    const btn = screen.getByRole('switch');
    expect(btn).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(btn);
    expect(fn).toHaveBeenCalledWith(true);
  });

  it('Badge renders children', () => {
    render(<Badge tone="green">HEALTHY</Badge>);
    expect(screen.getByText('HEALTHY')).toBeInTheDocument();
  });

  it('StatCard renders label and value', () => {
    render(<StatCard label="Flags" value={42} />);
    expect(screen.getByText('Flags')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });
});
