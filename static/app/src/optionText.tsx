import { t } from './i18n';

export function calendarText(label: string) {
  return {
    label,
    calendarLabel: t('ui.calendar.label'),
    openCalendarLabel: t('ui.calendar.open'),
    previousMonthLabel: t('ui.calendar.prev'),
    nextMonthLabel: t('ui.calendar.next'),
    clearControlLabel: `${t('ui.calendar.clear')} · ${label}`,
  };
}
