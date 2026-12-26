"""Structured place evidence for plan recommendations. No geocoding or inference from listing prose."""

import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Callable, Optional


def _key(value: str) -> str:
    text = unicodedata.normalize('NFD', value.casefold())
    return re.sub(r'[\W_]+', ' ', ''.join(c for c in text if not unicodedata.combining(c))).strip()


# ResourceHub accepts country names as well as ISO 3166-1 alpha-2 codes. Python's
# standard library has no equivalent of Intl.DisplayNames (search/worldPlace.js).
# Match structured values only; in particular, never use a city as a country hint.
_COUNTRIES = {
    'AD': 'Andorra', 'AE': 'United Arab Emirates', 'AF': 'Afghanistan', 'AG': 'Antigua and Barbuda',
    'AI': 'Anguilla', 'AL': 'Albania', 'AM': 'Armenia', 'AO': 'Angola', 'AQ': 'Antarctica',
    'AR': 'Argentina', 'AS': 'American Samoa', 'AT': 'Austria', 'AU': 'Australia', 'AW': 'Aruba',
    'AX': 'Åland Islands', 'AZ': 'Azerbaijan', 'BA': 'Bosnia and Herzegovina', 'BB': 'Barbados',
    'BD': 'Bangladesh', 'BE': 'Belgium', 'BF': 'Burkina Faso', 'BG': 'Bulgaria', 'BH': 'Bahrain',
    'BI': 'Burundi', 'BJ': 'Benin', 'BL': 'Saint Barthélemy', 'BM': 'Bermuda', 'BN': 'Brunei',
    'BO': 'Bolivia', 'BQ': 'Caribbean Netherlands', 'BR': 'Brazil', 'BS': 'Bahamas', 'BT': 'Bhutan',
    'BV': 'Bouvet Island', 'BW': 'Botswana', 'BY': 'Belarus', 'BZ': 'Belize', 'CA': 'Canada',
    'CC': 'Cocos Islands', 'CD': 'Democratic Republic of the Congo', 'CF': 'Central African Republic',
    'CG': 'Republic of the Congo', 'CH': 'Switzerland', 'CI': 'Côte d’Ivoire', 'CK': 'Cook Islands',
    'CL': 'Chile', 'CM': 'Cameroon', 'CN': 'China', 'CO': 'Colombia', 'CR': 'Costa Rica', 'CU': 'Cuba',
    'CV': 'Cabo Verde', 'CW': 'Curaçao', 'CX': 'Christmas Island', 'CY': 'Cyprus', 'CZ': 'Czechia',
    'DE': 'Germany', 'DJ': 'Djibouti', 'DK': 'Denmark', 'DM': 'Dominica', 'DO': 'Dominican Republic',
    'DZ': 'Algeria', 'EC': 'Ecuador', 'EE': 'Estonia', 'EG': 'Egypt', 'EH': 'Western Sahara',
    'ER': 'Eritrea', 'ES': 'Spain', 'ET': 'Ethiopia', 'FI': 'Finland', 'FJ': 'Fiji', 'FK': 'Falkland Islands',
    'FM': 'Micronesia', 'FO': 'Faroe Islands', 'FR': 'France', 'GA': 'Gabon', 'GB': 'United Kingdom',
    'GD': 'Grenada', 'GE': 'Georgia', 'GF': 'French Guiana', 'GG': 'Guernsey', 'GH': 'Ghana',
    'GI': 'Gibraltar', 'GL': 'Greenland', 'GM': 'Gambia', 'GN': 'Guinea', 'GP': 'Guadeloupe',
    'GQ': 'Equatorial Guinea', 'GR': 'Greece', 'GS': 'South Georgia and the South Sandwich Islands',
    'GT': 'Guatemala', 'GU': 'Guam', 'GW': 'Guinea-Bissau', 'GY': 'Guyana', 'HK': 'Hong Kong',
    'HM': 'Heard Island and McDonald Islands', 'HN': 'Honduras', 'HR': 'Croatia', 'HT': 'Haiti',
    'HU': 'Hungary', 'ID': 'Indonesia', 'IE': 'Ireland', 'IL': 'Israel', 'IM': 'Isle of Man', 'IN': 'India',
    'IO': 'British Indian Ocean Territory', 'IQ': 'Iraq', 'IR': 'Iran', 'IS': 'Iceland', 'IT': 'Italy',
    'JE': 'Jersey', 'JM': 'Jamaica', 'JO': 'Jordan', 'JP': 'Japan', 'KE': 'Kenya', 'KG': 'Kyrgyzstan',
    'KH': 'Cambodia', 'KI': 'Kiribati', 'KM': 'Comoros', 'KN': 'Saint Kitts and Nevis', 'KP': 'North Korea',
    'KR': 'South Korea', 'KW': 'Kuwait', 'KY': 'Cayman Islands', 'KZ': 'Kazakhstan', 'LA': 'Laos',
    'LB': 'Lebanon', 'LC': 'Saint Lucia', 'LI': 'Liechtenstein', 'LK': 'Sri Lanka', 'LR': 'Liberia',
    'LS': 'Lesotho', 'LT': 'Lithuania', 'LU': 'Luxembourg', 'LV': 'Latvia', 'LY': 'Libya', 'MA': 'Morocco',
    'MC': 'Monaco', 'MD': 'Moldova', 'ME': 'Montenegro', 'MF': 'Saint Martin', 'MG': 'Madagascar',
    'MH': 'Marshall Islands', 'MK': 'North Macedonia', 'ML': 'Mali', 'MM': 'Myanmar', 'MN': 'Mongolia',
    'MO': 'Macao', 'MP': 'Northern Mariana Islands', 'MQ': 'Martinique', 'MR': 'Mauritania',
    'MS': 'Montserrat', 'MT': 'Malta', 'MU': 'Mauritius', 'MV': 'Maldives', 'MW': 'Malawi', 'MX': 'Mexico',
    'MY': 'Malaysia', 'MZ': 'Mozambique', 'NA': 'Namibia', 'NC': 'New Caledonia', 'NE': 'Niger',
    'NF': 'Norfolk Island', 'NG': 'Nigeria', 'NI': 'Nicaragua', 'NL': 'Netherlands', 'NO': 'Norway',
    'NP': 'Nepal', 'NR': 'Nauru', 'NU': 'Niue', 'NZ': 'New Zealand', 'OM': 'Oman', 'PA': 'Panama',
    'PE': 'Peru', 'PF': 'French Polynesia', 'PG': 'Papua New Guinea', 'PH': 'Philippines', 'PK': 'Pakistan',
    'PL': 'Poland', 'PM': 'Saint Pierre and Miquelon', 'PN': 'Pitcairn Islands', 'PR': 'Puerto Rico',
    'PS': 'Palestine', 'PT': 'Portugal', 'PW': 'Palau', 'PY': 'Paraguay', 'QA': 'Qatar', 'RE': 'Réunion',
    'RO': 'Romania', 'RS': 'Serbia', 'RU': 'Russia', 'RW': 'Rwanda', 'SA': 'Saudi Arabia',
    'SB': 'Solomon Islands', 'SC': 'Seychelles', 'SD': 'Sudan', 'SE': 'Sweden', 'SG': 'Singapore',
    'SH': 'Saint Helena', 'SI': 'Slovenia', 'SJ': 'Svalbard and Jan Mayen', 'SK': 'Slovakia',
    'SL': 'Sierra Leone', 'SM': 'San Marino', 'SN': 'Senegal', 'SO': 'Somalia', 'SR': 'Suriname',
    'SS': 'South Sudan', 'ST': 'São Tomé and Príncipe', 'SV': 'El Salvador', 'SX': 'Sint Maarten',
    'SY': 'Syria', 'SZ': 'Eswatini', 'TC': 'Turks and Caicos Islands', 'TD': 'Chad',
    'TF': 'French Southern Territories', 'TG': 'Togo', 'TH': 'Thailand', 'TJ': 'Tajikistan',
    'TK': 'Tokelau', 'TL': 'Timor-Leste', 'TM': 'Turkmenistan', 'TN': 'Tunisia', 'TO': 'Tonga',
    'TR': 'Türkiye', 'TT': 'Trinidad and Tobago', 'TV': 'Tuvalu', 'TW': 'Taiwan', 'TZ': 'Tanzania',
    'UA': 'Ukraine', 'UG': 'Uganda', 'UM': 'United States Minor Outlying Islands', 'US': 'United States',
    'UY': 'Uruguay', 'UZ': 'Uzbekistan', 'VA': 'Vatican City', 'VC': 'Saint Vincent and the Grenadines',
    'VE': 'Venezuela', 'VG': 'British Virgin Islands', 'VI': 'US Virgin Islands', 'VN': 'Vietnam',
    'VU': 'Vanuatu', 'WF': 'Wallis and Futuna', 'WS': 'Samoa', 'YE': 'Yemen', 'YT': 'Mayotte',
    'ZA': 'South Africa', 'ZM': 'Zambia', 'ZW': 'Zimbabwe',
}
_CODES = {_key(name): code for code, name in _COUNTRIES.items()}
_CODES.update({
    'can': 'CA', 'uk': 'GB', 'u k': 'GB', 'gbr': 'GB', 'britain': 'GB', 'great britain': 'GB',
    'england': 'GB', 'scotland': 'GB', 'wales': 'GB', 'northern ireland': 'GB', 'royaume uni': 'GB',
    'u s': 'US', 'usa': 'US', 'u s a': 'US', 'united states of america': 'US', 'etats unis': 'US',
    'brasil': 'BR', 'deutschland': 'DE', 'espana': 'ES', 'italia': 'IT', '日本': 'JP', '中国': 'CN',
    'uae': 'AE', 'turkey': 'TR', 'rsa': 'ZA', 'republic of korea': 'KR', 'bharat': 'IN',
    'czech republic': 'CZ', 'ivory coast': 'CI', 'cape verde': 'CV', 'new zealand': 'NZ',
})


def _country(text: str) -> str:
    key = _key(text)
    return key.upper() if key.upper() in _COUNTRIES else _CODES.get(key, '')


# Retain the province-only records created before country was collected.
PROVINCES = {
    'on': 'ON', 'ontario': 'ON', 'bc': 'BC', 'british columbia': 'BC', 'ab': 'AB', 'alberta': 'AB',
    'sk': 'SK', 'saskatchewan': 'SK', 'mb': 'MB', 'manitoba': 'MB', 'qc': 'QC', 'quebec': 'QC', 'québec': 'QC',
    'nb': 'NB', 'new brunswick': 'NB', 'ns': 'NS', 'nova scotia': 'NS', 'pe': 'PE', 'pei': 'PE',
    'prince edward island': 'PE', 'nl': 'NL', 'newfoundland and labrador': 'NL', 'newfoundland': 'NL',
    'yt': 'YT', 'yukon': 'YT', 'nt': 'NT', 'northwest territories': 'NT', 'nu': 'NU', 'nunavut': 'NU',
    'colombie-britannique': 'BC', 'nouveau-brunswick': 'NB', 'nouvelle-écosse': 'NS', 'labrador': 'NL',
    'terre-neuve-et-labrador': 'NL', 'territoires du nord-ouest': 'NT', 'île-du-prince-édouard': 'PE',
    'yukon territory': 'YT',
}


def province_code(value: Any) -> Optional[str]:
    """Canadian code, '' for no province (not proof of coverage), None for an unrecognized value."""
    text = str(value or '').strip().lower().rstrip('.')
    return PROVINCES.get(text) if text else ''


@dataclass(frozen=True)
class Place:
    country: str = ''
    region: str = ''
    city: str = ''

    @property
    def province(self) -> Optional[str]:
        return self.region if self.country == 'CA' and self.region else None

    def accepts(self, listing: Optional['Place']) -> bool:
        if not self.country or not listing or listing.country != self.country:
            return False
        if self.region and listing.region and self.region != listing.region:
            return False
        if self.city and listing.city:
            return self.city == listing.city
        if self.country == 'CA':
            # A province-wide or country-only Canadian entry has explicit area
            # evidence. A blank location, or a city by itself, does not.
            if not listing.city:
                return not listing.region or listing.region == self.region
            return not self.region or self.region == listing.region
        return not self.city


def place_of(row: dict[str, Any]) -> Optional[Place]:
    """Read profiles.location, resources.location or a flat request/plan tool.

    None means no scope was supplied. An incomplete or contradictory scope
    must not silently fall back to a saved Canadian profile or match anything.
    """
    nested = row.get('location')
    if nested and not isinstance(nested, dict):
        return Place()
    location: dict[str, Any] = nested or {}

    def field(names: tuple[str, ...], normalize: Callable[[str], str]) -> Optional[str]:
        values: set[str] = set()
        for source in (location, row):
            for name in names:
                value = source.get(name)
                if value is None or (isinstance(value, str) and not value.strip()):
                    continue
                if not isinstance(value, str) or not (key := normalize(value)):
                    return None
                values.add(key)
        return next(iter(values), '') if len(values) <= 1 else None

    country = field(('country', 'country_code', 'countryCode'), _country)
    region = field(('province', 'state', 'region', 'geo_province'), lambda s: province_code(s) or _key(s))
    city = field(('city', 'town', 'municipality'), _key)
    if country is None or region is None or city is None:
        return Place()
    if not (country or region or city):
        return None
    if province_code(region):
        if country and country != 'CA':
            return Place()
        country = 'CA'
    elif country == 'CA' and region:
        return Place()
    return Place(country, region, city)