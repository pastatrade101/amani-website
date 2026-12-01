import https from 'node:https';
import { pipeline, Readable } from 'node:stream';
import zlib from 'node:zlib';
import { GT_DOMAIN, rewriteLocation, rewriteTranslatedHtml } from '$lib/translation-proxy';

/**
 * /fr/…, /de/… and the other translated addresses, fetched from GTranslate
 * (the client's paid plan) and fixed on the way through, as the old WordPress
 * plugin did; the rules are in lib/translation-proxy. This used to be done by
 * Caddy, which could pass pages through but not fix them, so every translated
 * page pointed its canonical link at fr.key2africasafaris.com, a host that
 * does not exist.
 */

// The plugin picks the server from md5("key2africasafaris.com"): van.
const GT_SERVER = 'van.tdn.gtranslate.net';
// GTranslate's own certificate authority (the plugin's url_addon/cacert.pem, valid to 2029-02-17).
const GT_CA = `-----BEGIN CERTIFICATE-----
MIIDmzCCAoOgAwIBAgIJALjD5B2Tw5WVMA0GCSqGSIb3DQEBCwUAMGQxCzAJBgNV
BAYTAlVTMQswCQYDVQQIDAJDQTEWMBQGA1UEBwwNU2FuIEZyYW5jaXNjbzEXMBUG
A1UECgwOR1RyYW5zbGF0ZSBJbmMxFzAVBgNVBAMMDmd0cmFuc2xhdGUuY29tMB4X
DTE5MDIyMDE2NDcwN1oXDTI5MDIxNzE2NDcwN1owZDELMAkGA1UEBhMCVVMxCzAJ
BgNVBAgMAkNBMRYwFAYDVQQHDA1TYW4gRnJhbmNpc2NvMRcwFQYDVQQKDA5HVHJh
bnNsYXRlIEluYzEXMBUGA1UEAwwOZ3RyYW5zbGF0ZS5jb20wggEiMA0GCSqGSIb3
DQEBAQUAA4IBDwAwggEKAoIBAQC3wWCPu05M9T9rpJR8rY/RYPEkyL5EmGUcirMe
EJncOQnv0cKEU722xBuLBN2RPT/+pM2nVcMKbp/aFbJ5PX8BR6ZXKaGDQMPHdASV
nM20yt1RJc+qNHDUL1vDvIlNfV+ux3by+k/dNNCXYj2BBzVbhqoJefHNtry3QnQ3
AJ5hf09PHKtLAMS6PeaVmHn6XfCsKK2iQ5hD6qN85C8x7GiltEJD0Np0zM9nTim2
ilQfpvF5JaDM0lf9vNJDseQ7JOlBM/WcQ3BtgbswFvq3kIMcIGTjqsw/dtNcUUpV
PsGwz797bq31aFug0J0a9DMYMgbErPlC0r6JkazU3hdBvcF7AgMBAAGjUDBOMB0G
A1UdDgQWBBTHGSln6Hs9Rk7iLECUbjMcB99b4jAfBgNVHSMEGDAWgBTHGSln6Hs9
Rk7iLECUbjMcB99b4jAMBgNVHRMEBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQBZ
RWN7otrYojEehmjd3ybFrU95R9W4uLWV/LBUlW+sARAmunmQve0hARG8nOP0Tg4m
5I0v1vxY1wVnYV6hi1+gba+ynBnNt7XkebqXC1Qq99WdQfi2M/a1clIbFZUJhWec
Wv5WqXaafW102b/z7syZkRtrtZ6YhGSMtwd071C9KQbE025wqDVM2TioL6viSpZG
YDYks7e7ogS4fUAorODAxT0FZ1GZM0HaZ/XQG33SpoG5saHHxflMqTh4dLcnh5KN
W++ZZCwEYKrLi5slHjlyciZU7EWJNLWOnqNMZUxLX2yZ/hh9idzazEzm9IoQYrGP
dAifs/vxi/FmcAllKc1Y
-----END CERTIFICATE-----
`;

// Idle connections are closed after 15 s, before GTranslate's own keep-alive
// limit, so a request rarely lands on a socket the far end has just closed.
const agent = new https.Agent({ keepAlive: true, ca: GT_CA, timeout: 15_000 });
const TIMEOUT_MS = 60_000;

// Not sent on to GTranslate: hop-by-hop headers, the original host, and the
// visitor's encodings (pages come back gzipped, are unpacked to be rewritten,
// and Caddy compresses them again for the visitor).
const DROP_REQUEST = new Set(['host', 'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'accept-encoding', 'content-length', 'x-forwarded-host', 'authorization', 'proxy-authorization']);
// Not passed back: hop-by-hop headers, a length no longer true after
// rewriting, and preload hints for the language host.
const DROP_RESPONSE = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'link']);

/** A response body unpacked from the encoding GTranslate sent it in. */
function unpacked(upstream: import('node:http').IncomingMessage): Readable {
	const encoding = String(upstream.headers['content-encoding'] ?? '').trim().toLowerCase();
	const decoder =
		encoding === 'gzip' || encoding === 'x-gzip' ? zlib.createGunzip() : encoding === 'deflate' ? zlib.createInflate() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
	if (!decoder) return upstream;
	// pipeline, not pipe: a connection reset or timeout mid-body must end the
	// read with an error (→ 503), not leave the decoder waiting forever.
	pipeline(upstream, decoder, () => {});
	return decoder;
}

function unavailable(englishPath: string, method: string): Response {
	const english = englishPath.replace(/^\/+/, '/').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
	const body = `<!doctype html><meta charset="utf-8"><title>Translation unavailable</title><p>This translation is not available right now. <a href="${english}">Read the page in English</a>.</p>`;
	return new Response(method === 'HEAD' ? null : body, {
		status: 503,
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '60' }
	});
}

/**
 * The page at `path` (an English address, with its `search`) in language
 * `code`, for this request: the same method, cookies and body, the visitor's
 * address for GTranslate's limits, and the answer rewritten for `url.host`.
 */
export async function proxyTranslation(request: Request, url: URL, code: string, path: string, search: string, visitor: string): Promise<Response> {
	const headers: Record<string, string> = {};
	request.headers.forEach((value, key) => {
		// Sec-Fetch-* would make GTranslate's own fetch of the English page look
		// like a browser visit, which lib/page-cache lets the browser keep.
		if (!DROP_REQUEST.has(key) && !key.startsWith('sec-fetch-')) headers[key] = value;
	});
	headers.host = `${code}.${GT_DOMAIN}`;
	// GTranslate answers 403 to a request without Accept (some crawlers send none).
	headers.accept ||= '*/*';
	headers['accept-encoding'] = 'gzip';
	headers['x-forwarded-proto'] = 'https';
	if (visitor) {
		headers['x-gt-viewer-ip'] = visitor;
		headers['x-forwarded-for'] = visitor;
	}
	const method = request.method.toUpperCase();
	const body = method === 'GET' || method === 'HEAD' ? null : Buffer.from(await request.arrayBuffer());
	if (body) headers['content-length'] = String(body.length);

	const send = () =>
		new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
			const outgoing = https.request(
				{ host: GT_SERVER, servername: GT_SERVER, port: 443, agent, method, path: `${path}${search}`, headers, timeout: TIMEOUT_MS, signal: AbortSignal.timeout(TIMEOUT_MS) },
				resolve
			);
			outgoing.on('timeout', () => outgoing.destroy(new Error('GTranslate timed out')));
			outgoing.on('error', (error) => reject(Object.assign(error, { reusedSocket: outgoing.reusedSocket })));
			outgoing.end(body ?? undefined);
		});

	try {
		let upstream: import('node:http').IncomingMessage;
		try {
			upstream = await send();
		} catch (error) {
			// A kept-alive connection GTranslate closed as we wrote to it: the
			// request never arrived, so one fresh try is safe (Node's advice).
			const code = (error as NodeJS.ErrnoException).code;
			if (!body && (error as { reusedSocket?: boolean }).reusedSocket && (code === 'ECONNRESET' || code === 'EPIPE')) upstream = await send();
			else throw error;
		}

		const status = upstream.statusCode ?? 502;
		const out = new Headers();
		for (const [key, value] of Object.entries(upstream.headers)) {
			if (value === undefined || DROP_RESPONSE.has(key)) continue;
			for (const one of Array.isArray(value) ? value : [value]) out.append(key, key === 'location' ? rewriteLocation(one, code) : one);
		}
		if (method === 'HEAD' || status === 204 || status === 304) {
			upstream.resume();
			return new Response(null, { status, headers: out });
		}
		// Pages are rewritten, so they go back unpacked. Anything else passes
		// through as it came, still packed when the visitor accepts that.
		const encoding = (out.get('content-encoding') ?? '').trim().toLowerCase();
		if ((out.get('content-type') ?? '').toLowerCase().startsWith('text/html')) {
			const chunks: Buffer[] = [];
			for await (const chunk of unpacked(upstream)) chunks.push(chunk as Buffer);
			out.delete('content-encoding');
			return new Response(rewriteTranslatedHtml(Buffer.concat(chunks).toString('utf8'), code, url.host), { status, headers: out });
		}
		if (encoding && !(request.headers.get('accept-encoding') ?? '').toLowerCase().includes(encoding)) {
			out.delete('content-encoding');
			return new Response(Readable.toWeb(unpacked(upstream)) as ReadableStream, { status, headers: out });
		}
		return new Response(Readable.toWeb(upstream) as ReadableStream, { status, headers: out });
	} catch (error) {
		console.warn('[translation]', code, path, error instanceof Error ? error.message : error);
		return unavailable(path, method);
	}
}
