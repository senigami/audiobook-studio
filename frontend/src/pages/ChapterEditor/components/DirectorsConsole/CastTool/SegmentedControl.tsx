import { useEffect } from 'react';
import { useRovingTabindex } from '@/hooks/useRovingTabindex';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  options: SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  testId?: string;
  /** Stretch across the inspector width instead of hugging the labels. */
  fill?: boolean;
  className?: string;
}

/**
 * A small segmented control (radio group): one tab stop, and as in the APG
 * radio pattern the arrow keys move and select, wrapping at the ends (#610).
 * Enter or Space also picks. Same look as the toolbar's mode
 * switch so the inspector speaks the same visual language.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  testId,
  fill = false,
  className,
}: SegmentedControlProps<T>) {
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const roving = useRovingTabindex({
    itemCount: options.length,
    orientation: 'horizontal',
    initialIndex: selectedIndex,
    loop: true,
    selectionFollowsFocus: true,
    isItemDisabled: (index) => Boolean(options[index]?.disabled),
    onActivate: (index) => {
      const option = options[index];
      if (option && !option.disabled) onChange(option.value);
    },
  });

  // The tab stop follows the value when it changes from outside (a shortcut).
  const { setActiveIndex } = roving;
  useEffect(() => {
    setActiveIndex(selectedIndex, { focus: false });
  }, [selectedIndex, setActiveIndex]);

  return (
    <div
      className={['workspace-segmented', fill ? 'workspace-segmented--fill' : '', className ?? ''].filter(Boolean).join(' ')}
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        const itemProps = roving.getItemProps(index);
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            title={option.title}
            className={`workspace-segmented__item${selected ? ' workspace-segmented__item--selected' : ''}`}
            {...itemProps}
            onClick={() => {
              roving.setActiveIndex(index, { focus: false });
              if (!option.disabled) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
