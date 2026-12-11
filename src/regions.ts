// Region membership: one explicit list per region, so the country list can be read
// and checked without running code. Exactly the 193 UN members plus Vatican City,
// Palestine, Kosovo and Taiwan. Region lists may overlap (Russia is in Europe and in
// Asia & Oceania); World is the full playable list.
import { t } from './i18n';
import type { View } from './types';

export type Region = 'europe' | 'africa' | 'americas' | 'asia' | 'world';

export const DEFAULT_REGION: Region = 'europe';

export const REGION_ORDER: readonly Region[] = ['europe', 'africa', 'americas', 'asia', 'world'];

export const REGION_LABEL: Record<Region, string> = {
  europe: t('region.europe'),
  africa: t('region.africa'),
  americas: t('region.americas'),
  asia: t('region.asia'),
  world: t('region.world'),
};

export const REGION_CODES: Record<Region, readonly string[]> = {
  europe: [
    'AD', 'AL', 'AT', 'BA', 'BE', 'BG', 'BY', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES',
    'FI', 'FR', 'GB', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MC',
    'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'RS', 'RU', 'SE', 'SI', 'SK',
    'SM', 'UA', 'VA', 'XK',
  ],
  africa: [
    'AO', 'BF', 'BI', 'BJ', 'BW', 'CD', 'CF', 'CG', 'CI', 'CM', 'CV', 'DJ', 'DZ', 'EG',
    'ER', 'ET', 'GA', 'GH', 'GM', 'GN', 'GQ', 'GW', 'KE', 'KM', 'LR', 'LS', 'LY', 'MA',
    'MG', 'ML', 'MR', 'MU', 'MW', 'MZ', 'NA', 'NE', 'NG', 'RW', 'SC', 'SD', 'SL', 'SN',
    'SO', 'SS', 'ST', 'SZ', 'TD', 'TG', 'TN', 'TZ', 'UG', 'ZA', 'ZM', 'ZW',
  ],
  americas: [
    'AG', 'AR', 'BB', 'BO', 'BR', 'BS', 'BZ', 'CA', 'CL', 'CO', 'CR', 'CU', 'DM', 'DO',
    'EC', 'GD', 'GT', 'GY', 'HN', 'HT', 'JM', 'KN', 'LC', 'MX', 'NI', 'PA', 'PE', 'PY',
    'SR', 'SV', 'TT', 'US', 'UY', 'VC', 'VE',
  ],
  asia: [
    'AE', 'AF', 'AM', 'AU', 'AZ', 'BD', 'BH', 'BN', 'BT', 'CN', 'FJ', 'FM', 'GE', 'ID',
    'IL', 'IN', 'IQ', 'IR', 'JO', 'JP', 'KG', 'KH', 'KI', 'KP', 'KR', 'KW', 'KZ', 'LA',
    'LB', 'LK', 'MH', 'MM', 'MN', 'MV', 'MY', 'NP', 'NR', 'NZ', 'OM', 'PG', 'PH', 'PK',
    'PS', 'PW', 'QA', 'RU', 'SA', 'SB', 'SG', 'SY', 'TH', 'TJ', 'TL', 'TM', 'TO', 'TR',
    'TV', 'TW', 'UZ', 'VN', 'VU', 'WS', 'YE',
  ],
  world: [
    'AD', 'AE', 'AF', 'AG', 'AL', 'AM', 'AO', 'AR', 'AT', 'AU', 'AZ', 'BA', 'BB', 'BD',
    'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BN', 'BO', 'BR', 'BS', 'BT', 'BW', 'BY', 'BZ',
    'CA', 'CD', 'CF', 'CG', 'CH', 'CI', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CY',
    'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE', 'EG', 'ER', 'ES', 'ET', 'FI',
    'FJ', 'FM', 'FR', 'GA', 'GB', 'GD', 'GE', 'GH', 'GM', 'GN', 'GQ', 'GR', 'GT', 'GW',
    'GY', 'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IN', 'IQ', 'IR', 'IS', 'IT', 'JM',
    'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KZ', 'LA', 'LB',
    'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MG',
    'MH', 'MK', 'ML', 'MM', 'MN', 'MR', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
    'NE', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NZ', 'OM', 'PA', 'PE', 'PG', 'PH', 'PK',
    'PL', 'PS', 'PT', 'PW', 'PY', 'QA', 'RO', 'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD',
    'SE', 'SG', 'SI', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SY', 'SZ',
    'TD', 'TG', 'TH', 'TJ', 'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA',
    'UG', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VN', 'VU', 'WS', 'XK', 'YE', 'ZA', 'ZM',
    'ZW',
  ],
};

export const REGION_SET = Object.fromEntries(
  REGION_ORDER.map((r) => [r, new Set(REGION_CODES[r])]),
) as unknown as Record<Region, ReadonlySet<string>>;

/** The framing each region opens on (and returns to after Restart). */
export const REGION_START: Record<Region, View> = {
  europe: { lon: 15, lat: 52, zoom: 1.5 },
  africa: { lon: 20, lat: 2, zoom: 1.5 },
  americas: { lon: -72, lat: 12, zoom: 1.55 },
  asia: { lon: 110, lat: 8, zoom: 1.6 },
  world: { lon: 10, lat: 18, zoom: 2.2 },
};

/** The share card's globe framing: the region on the near side, with room for the text. */
export const REGION_CARD: Record<Region, View> = {
  europe: { lon: 15, lat: 52, zoom: 0.85 },
  africa: { lon: 20, lat: 2, zoom: 1.05 },
  americas: { lon: -72, lat: 12, zoom: 1.2 },
  asia: { lon: 110, lat: 8, zoom: 1.25 },
  world: { lon: 10, lat: 18, zoom: 1.9 },
};

export const isRegion = (value: string): value is Region =>
  (REGION_ORDER as readonly string[]).includes(value);

/**
 * A `region` query value: absent (null) means "use the remembered choice", an
 * unknown value falls back to Europe as the spec requires.
 */
export function parseRegion(value: string | null | undefined): Region | null {
  if (value === null || value === undefined || value === '') return null;
  return isRegion(value) ? value : DEFAULT_REGION;
}
