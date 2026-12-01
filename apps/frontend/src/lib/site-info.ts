export const siteInfo = {
	brand: 'Key2africa Safaris',
	company: 'Key2africa Tours and Safaris ltd',
	description: 'Explore Tanzania with Key2africa Tours and Safaris ltd. Discover private safaris, the Serengeti, Ngorongoro and Zanzibar journeys planned around you.'
} as const;

/** The website node for the home page; the company itself is printed once by the root layout (lib/seo organizationSchema). */
export function websiteSchema(origin: string) {
	const url = new URL('/', origin).href;
	return {
		'@context': 'https://schema.org',
		'@type': 'WebSite',
		'@id': `${url}#website`,
		url,
		name: siteInfo.company,
		alternateName: siteInfo.brand,
		inLanguage: 'en',
		publisher: { '@id': `${url}#organization` }
	};
}
