/**
 * tiny-etag
 *
 * @copyright 2026 Jason Mulligan <jason.mulligan@avoidwork.com>
 * @license BSD-3-Clause
 * @version 4.0.5
 */
'use strict';

var tinyLru = require('tiny-lru');
var node_crypto = require('node:crypto');

// Hash algorithm for ETag digests
const BASE64 = "base64";
const SHA256 = "sha256";
// Cacheable response header names (filtered by ETag#keep)
const CACHE_CONTROL = "cache-control";
const CONTENT_LOCATION = "content-location";
const DATE = "date";
const ETAG = "etag";
const EXPIRES = "expires";
const VARY = "vary";
// Default mimetype used when hashing request/response bodies
const TEXT_PLAIN = "text/plain";
// Default cache size (1000 entries) when none is provided to etag()
const INT_DEFAULT_CACHE = 1e3;
// Maximum length (in characters) of a cached header value
const MAX_HEADER_SIZE = 8192;
// Numeric constants: zero, HTTP status codes, and the ms divisor for timestamps
const INT_0 = 0;
const INT_200 = 200;
const INT_304 = 304;
const INT_1000 = 1000;
// HTTP method and event names
const GET = "GET";
const FINISH = "finish";
// Request headers that affect ETag matching
const RANGE = "range";
const IF_NONE_MATCH = "if-none-match";
// Empty string sentinel
const EMPTY = "";
// Cache-control directive values that disqualify a response from caching
const NO_CACHE = "no-cache";
const NO_STORE = "no-store";
const PRIVATE = "private";
const CONTENT_TYPE = "content-type";
const MAX_AGE_0 = "max-age=0";
const S_MAXAGE_0 = "s-maxage=0";
// Type-check sentinel for string values
const STRING = "string";

class ETag {
	constructor(cacheSize, cacheTTL, mimetype) {
		this.cache = tinyLru.lru(cacheSize, cacheTTL);
		this.mimetype = mimetype;
		this.sequence = 0;
		// Bind here so the middleware works whether the instance is
		// created via the etag() factory or directly with new ETag().
		this.middleware = this.middleware.bind(this);
	}

	create(arg = EMPTY, mimetype = this.mimetype) {
		return `"${this.hash(arg, mimetype)}"`;
	}

	hash(arg = EMPTY, mimetype = this.mimetype) {
		let serialized;

		try {
			serialized = typeof arg === STRING ? arg : JSON.stringify(arg);
		} catch {
			// Circular or non-serializable structures must not hang the
			// request; fall back to a stable string representation.
			serialized = String(arg);
		}

		const input = `${serialized}_${mimetype}`;

		return node_crypto.createHash(SHA256).update(input).digest(BASE64);
	}

	keep(arg) {
		return (
			arg === CACHE_CONTROL ||
			arg === CONTENT_LOCATION ||
			arg === CONTENT_TYPE ||
			arg === DATE ||
			arg === ETAG ||
			arg === EXPIRES ||
			arg === VARY
		);
	}

	matches(header, etag) {
		if (header === void 0) {
			return false;
		}

		if (header === "*") {
			return true;
		}

		return header.split(",").some((candidate) => candidate.trim() === etag);
	}

	middleware(req, res, next) {
		if (req.method === GET) {
			const uri = (req.parsed || this.parse(req)).href,
				key = this.hash(uri, req.headers.accept),
				cached = this.cache.get(key);

			res.on(FINISH, () => {
				const headers = res.getHeaders(),
					status = res.statusCode;

				if ((status === INT_200 || status === INT_304) && ETAG in headers && this.valid(headers)) {
					this.register(key, {
						etag: headers.etag,
						headers: headers,
						timestamp: cached ? cached.timestamp : Math.floor(Date.now() / INT_1000),
						sequence: ++this.sequence,
					});
				}
			});

			if (
				cached !== void 0 &&
				ETAG in cached &&
				RANGE in req.headers === false &&
				this.matches(req.headers[IF_NONE_MATCH], cached.etag)
			) {
				const headers = structuredClone(cached.headers);

				headers.age = Math.max(INT_0, Math.floor(Date.now() / INT_1000) - cached.timestamp);
				res.removeHeader(CACHE_CONTROL);
				res.status(INT_304);
				res.set(headers);
				res.send(EMPTY);
			} else {
				next();
			}
		} else {
			next();
		}
	}

	parse(arg) {
		if (typeof arg === STRING) {
			return new URL(arg);
		}

		// Prefer the documented Host header; fall back to the server's
		// listening address via the public address() API rather than the
		// undocumented _connectionKey internal.
		const host = arg.headers.host || this.address(arg),
			url = host === void 0 ? void 0 : new URL(`http://${host}${arg.url}`);

		if (url === void 0) {
			throw new Error("Unable to determine request host for ETag cache key");
		}

		return url;
	}

	address(arg) {
		const address = arg.socket?.server?.address?.();

		return address === void 0 ? void 0 : `${address.address}:${address.port}`;
	}

	register(key, arg) {
		let state;

		try {
			state = structuredClone(arg);
		} catch {
			// Non-cloneable header values (functions, symbols, class instances)
			// must not crash the finish handler; skip caching instead.
			return this;
		}

		// Guard against the concurrent-request race: if a newer entry was
		// registered while this response was in flight, do not overwrite it
		// with stale headers.
		const current = this.cache.get(key);

		if (current !== void 0 && current.sequence > state.sequence) {
			return this;
		}

		state.headers = Object.keys(state.headers)
			.filter((i) => this.keep(i.toLowerCase()))
			.reduce((a, v) => {
				const value = state.headers[v];

				// Bound each cached header value so a single oversized
				// header cannot bloat the cache without limit.
				if (typeof value === STRING && value.length <= MAX_HEADER_SIZE) {
					a[v] = value;
				}

				return a;
			}, {});

		this.cache.set(key, state);

		return this;
	}

	valid(headers) {
		const header = headers[CACHE_CONTROL] || EMPTY;

		if (header.length === INT_0) {
			return true;
		}

		// Parse the comma-separated directive list instead of substring
		// matching, so directives are checked by name and parameterized
		// values (max-age, s-maxage) are honored.
		const directives = header.split(",").map((directive) => directive.trim().toLowerCase());

		return (
			directives.includes(NO_CACHE) === false &&
			directives.includes(NO_STORE) === false &&
			directives.includes(PRIVATE) === false &&
			directives.some((directive) => directive === MAX_AGE_0 || directive === S_MAXAGE_0) === false
		);
	}
}

function etag({
	cacheSize = INT_DEFAULT_CACHE,
	cacheTTL = INT_0,
	mimetype = TEXT_PLAIN,
} = {}) {
	return new ETag(cacheSize, cacheTTL, mimetype);
}

exports.ETag = ETag;
exports.etag = etag;
