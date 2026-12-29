import React, { lazy, Suspense, useEffect, useState } from 'react';

const AlertCenter = lazy(() => import('./AlertCenter').then(m => ({ default: m.AlertCenter })));

const hasAlerts = () => !['', '[]', 'null'].includes(localStorage.getItem('price_alerts') ?? '');

/** Loads the alerts, which need the indicators and drawings, only for those who use them. */
export const AlertGate: React.FC = () => {
  const [isNeeded, setIsNeeded] = useState(hasAlerts);
  useEffect(() => {
    if (isNeeded) return;
    const look = () => { if (hasAlerts()) setIsNeeded(true); };
    window.addEventListener('price-alerts', look);
    window.addEventListener('storage', look);
    return () => {
      window.removeEventListener('price-alerts', look);
      window.removeEventListener('storage', look);
    };
  }, [isNeeded]);
  return isNeeded ? <Suspense fallback={null}><AlertCenter /></Suspense> : null;
};
