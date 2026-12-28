import React from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders a full-screen window outside the dashboard panel that opened it.
 * Panels are size containers, and some browsers position `fixed` children
 * against the container instead of the screen. The app root keeps the theme.
 */
export const ModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  createPortal(children, document.getElementById('application-container') ?? document.body);
