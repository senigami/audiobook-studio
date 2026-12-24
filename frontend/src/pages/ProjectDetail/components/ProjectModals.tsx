import React, { useRef } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';

export const CoverImageModal: React.FC<{ isOpen: boolean; onClose: () => void; imagePath: string }> = ({ isOpen, onClose, imagePath }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, isOpen, onClose);
  if (!isOpen) return null;
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Cover image" tabIndex={-1} style={{ outline: 'none', position: 'fixed', inset: 0, zIndex: 'var(--z-player-bar)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay-backdrop)', backdropFilter: 'blur(4px)' }} onClick={onClose}>
        <img src={imagePath} alt="Cover" style={{ maxWidth: '90vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: '8px', boxShadow: 'var(--shadow-xl)' }} onClick={e => e.stopPropagation()} />
    </div>
  );
};
