export const getSessionForTime = (timeStr?: string, dateStr?: string, mode: 'UTC' | 'Local' = 'UTC'): string => {
  if (!timeStr || typeof timeStr !== 'string') return 'Unknown';
  const parts = timeStr.trim().split(':');
  if (parts.length >= 1) {
    const hour = parseInt(parts[0], 10);
    const min = parts.length >= 2 ? parseInt(parts[1], 10) : 0;
    if (!isNaN(hour) && hour >= 0 && hour < 24) {
      if (mode === 'UTC') {
        if (hour >= 8 && hour <= 15) return 'London';
        if (hour >= 16 && hour <= 21) return 'New York';
        return 'Asian';
      } else {
        // Local Time translating browser timezone offset
        let year = 2026;
        let month = 6;
        let day = 11;
        if (dateStr && typeof dateStr === 'string' && dateStr.includes('-')) {
          const dateParts = dateStr.trim().split('-');
          if (dateParts.length >= 3) {
            const y = parseInt(dateParts[0], 10);
            const m = parseInt(dateParts[1], 10);
            const d = parseInt(dateParts[2], 10);
            if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
              year = y;
              month = m;
              day = d;
            }
          }
        }
        const utcDate = new Date(Date.UTC(year, month - 1, day, hour, isNaN(min) ? 0 : min));
        const localHour = utcDate.getHours();
        if (localHour >= 8 && localHour <= 15) return 'London';
        if (localHour >= 16 && localHour <= 21) return 'New York';
        return 'Asian';
      }
    }
  }
  return 'Unknown';
};
