/**
 * Countries for the enquiry forms: the flags the site ships, the East African
 * countries the catalogue can list, and every country a traveller may live in.
 * Plain TS, shared by the forms and the server actions that check them.
 */

/** Square flags in static/flags (flag-icons, MIT; licence beside them). */
const FLAG_FILES = new Set(['ae', 'at', 'au', 'be', 'ca', 'ch', 'cn', 'de', 'dk', 'es', 'eu', 'fr', 'gb', 'ie', 'in', 'it', 'ke', 'nl', 'no', 'nz', 'pl', 'pt', 'rw', 'se', 'tz', 'ug', 'us', 'za']);

/** The flag image for an ISO code, or '' when the site has none. */
export const flagSrc = (iso: string) => (FLAG_FILES.has(iso.toLowerCase()) ? `/flags/${iso.toLowerCase()}.svg` : '');

/** ISO codes of the destination countries (countries.ts EAST_AFRICA_COUNTRIES). */
const DESTINATION_ISO: Record<string, string> = {
	Tanzania: 'tz',
	Kenya: 'ke',
	Uganda: 'ug',
	Rwanda: 'rw',
	Burundi: 'bi',
	'South Sudan': 'ss',
	'Democratic Republic of the Congo': 'cd',
	Somalia: 'so'
};

/** The flag of a destination country, by its name. */
export const destinationFlag = (name: string) => flagSrc(DESTINATION_ISO[name] ?? '');

// ISO 3166-1 alpha-2, without the uninhabited territories.
const RESIDENCE_CODES = (
	'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ ' +
	'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP ' +
	'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ ' +
	'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
	'UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

let names: Map<string, string> | null = null;
function residenceNames(): Map<string, string> {
	if (names) return names;
	const display = new Intl.DisplayNames(['en'], { type: 'region' });
	names = new Map(RESIDENCE_CODES.map((code) => [code, display.of(code) ?? code]));
	return names;
}

/** Every country of residence, A to Z by its English name. */
export const residenceOptions = (): { code: string; name: string }[] =>
	[...residenceNames()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, 'en'));

export const isResidence = (code: unknown): code is string => typeof code === 'string' && residenceNames().has(code);

/** "United Kingdom" from "GB"; '' for anything else. */
export const residenceName = (code: string) => residenceNames().get(code) ?? '';
