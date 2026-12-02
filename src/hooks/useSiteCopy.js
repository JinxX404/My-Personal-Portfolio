import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { siteCopy } from 'lib/siteCopy.mjs';

/** Public heading or description from the dashboard, with the built-in default. */
export function useSiteCopy() {
  const { siteSettings } = usePortfolioSettings();
  const { lang } = useI18n();
  return (key) => siteCopy(siteSettings, key, lang);
}
