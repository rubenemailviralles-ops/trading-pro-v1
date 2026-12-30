import React from 'react';
import { Bell, X } from 'lucide-react';
import { closeToast, useToasts } from '../toasts';
import { ModalPortal } from './ModalPortal';

export const Toasts: React.FC = () => {
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return (
    <ModalPortal>
      <div className="alert-toasts" role="alert">
        {toasts.map(({ id, title, text, button, onPress }) => (
          <div key={id} className="alert-toast">
            <Bell className="w-4 h-4 shrink-0" />
            <p><b>{title}</b><span>{text}</span></p>
            <button type="button" className="replay-button" onClick={() => { onPress(); closeToast(id); }}>{button}</button>
            <button type="button" className="replay-icon" aria-label="Close" onClick={() => closeToast(id)}><X className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
    </ModalPortal>
  );
};
