import { t } from './i18n';

/** Keep the ADS counter and its input association, including after the limit is exceeded. */
export function counterText(value: string, total: number) {
  return {
    underMaximumMessage: t('form.count', { count: value.length, total }),
    overMaximumMessage: t('form.over', { total }),
  };
}
