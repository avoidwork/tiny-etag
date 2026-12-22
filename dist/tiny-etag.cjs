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
// Maximum aggregate length (in characters) of all cached header values per entry
const MAX_HEADERS_SIZE = 32768;
// Numeric constants: zero, HTTP status codes, and the ms divisor for timestamps
const INT_0 = 0;
const INT_200 = 200;
const INT_304 = 304;
const INT_1000 = 1000;
// HTTP method and event names
const GET = "GET";
const HEAD = "HEAD";
const FINISH = "finish";
// Request headers that affect ETag matching
const RANGE = "range";
const IF_RANGE = "if-range";
const IF_NONE_MATCH = "if-none-match";
const IF_MODIFIED_SINCE = "if-modified-since";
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
// Headers always included in the cache key, regardless of Vary,
// to prevent cross-user cache leakage on authenticated routes
const DEFAULT_VARY_HEADERS = ["authorization", "cookie"];
// Maximum allowed skew into the future for If-Modified-Since (5 years in ms)
const MAX_FUTURE_SKEW = 157680000000;

/**
 * ETag cache for express.js API compatible routers. Generates and
 * validates ETags, caches response state in an LRU, and serves
 * 304 Not Modified responses for matching conditional requests.
 */
class ETag {
	/**
	 * @param {number} cacheSize - Maximum number of cache entries
	 * @param {number} cacheTTL - Cache entry time-to-live in milliseconds (0 = no expiry)
	 * @param {string} mimetype - Default mimetype used when hashing bodies
	 */
	constructor(cacheSize, cacheTTL, mimetype, varyHeaders = DEFAULT_VARY_HEADERS) {
		this.cache = tinyLru.lru(cacheSize, cacheTTL);
		this.mimetype = mimetype;
		this.varyHeaders = varyHeaders;
		this.sequence = 0;
		// Bind here so the middleware works whether the instance is
		// created via the etag() factory or directly with new ETag().
		this.middleware = this.middleware.bind(this);
	}

	/**
	 * Creates a quoted ETag string for the given value.
	 * @param {*} [arg=""] - The value to hash (string or serializable object)
	 * @param {string} [mimetype] - Mimetype to include in the hash input
	 * @returns {string} A quoted ETag string
	 */
	create(arg = EMPTY, mimetype = this.mimetype) {
		return `"${this.hash(arg, mimetype)}"`;
	}

	/**
	 * Hashes the value and mimetype into a base64 digest. Circular or
	 * non-serializable structures fall back to String(arg) so hashing
	 * always completes.
	 * @param {*} [arg=""] - The value to hash
	 * @param {string} [mimetype] - Mimetype to include in the hash input
	 * @returns {string} Base64-encoded SHA256 digest
	 */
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

	/**
	 * Checks whether a header name is cacheable.
	 * @param {string} arg - Lowercased header name
	 * @returns {boolean} True if the header should be cached
	 */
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

	/**
	 * Checks whether a cached entry is stale based on its Expires
	 * header, per RFC 9111 section 4.2.1. A response with Expires in
	 * the past is stale and must not be served without revalidation.
	 * @param {object} cached - The cached entry
	 * @returns {boolean} True if the entry is stale
	 */
	stale(cached) {
		const expires = cached?.headers?.[EXPIRES];

		if (expires === void 0) {
			return false;
		}

		const when = Date.parse(expires);

		return Number.isNaN(when) === false && when <= Date.now();
	}

	/**
	 * Builds a conditional revalidation request from a cached entry,
	 * attaching If-None-Match (and If-Modified-Since when available)
	 * so the origin can confirm the entry is still fresh. Per RFC 9111
	 * section 5.2.2.1, a stale entry must be successfully revalidated
	 * before reuse when must-revalidate is present.
	 * @param {object} cached - The cached entry
	 * @returns {object} Headers to attach to a revalidation request
	 */
	revalidate(cached) {
		const headers = {};

		if (ETAG in cached) {
			headers[IF_NONE_MATCH] = cached.etag;
		}

		const lastModified = cached.headers?.["last-modified"];

		if (lastModified !== void 0) {
			headers[IF_MODIFIED_SINCE] = lastModified;
		}

		return headers;
	}

	/**
	 * Matches an If-None-Match header value against a cached etag,
	 * supporting comma-separated lists, the wildcard, and weak
	 * comparison per RFC 9110 section 8.8.3.2.
	 * @param {string|undefined} header - The If-None-Match header value
	 * @param {string} etag - The cached etag to match against
	 * @returns {boolean} True if the header matches the etag
	 */
	matches(header, etag) {
		if (header === void 0) {
			return false;
		}

		if (header === "*") {
			return true;
		}

		return header.split(",").some((candidate) => this.weakEqual(candidate.trim(), etag));
	}

	/**
	 * Compares two etags using weak comparison: the W/ prefix is
	 * ignored, so W/"abc" and "abc" represent the same entity.
	 * @param {string} a - The first etag
	 * @param {string} b - The second etag
	 * @returns {boolean} True if the etags are weakly equal
	 */
	weakEqual(a, b) {
		return a.replace(/^W\//, "") === b.replace(/^W\//, "");
	}

	/**
	 * Checks whether a request's If-Modified-Since header indicates
	 * the cached resource is unmodified, per RFC 9110 section 13.2.2.
	 * @param {object} req - The request object
	 * @param {object} cached - The cached entry
	 * @returns {boolean} True if the resource is unmodified since the given date
	 */
	notModifiedSince(req, cached) {
		const header = req.headers[IF_MODIFIED_SINCE];

		if (header === void 0 || cached.timestamp === void 0) {
			return false;
		}

		const since = Date.parse(header);

		if (Number.isNaN(since)) {
			return false;
		}

		// Reject dates more than five years in the future: a crafted
		// far-future If-Modified-Since would otherwise cause spurious
		// 304s for any cached entry.
		if (since > Date.now() + MAX_FUTURE_SKEW) {
			return false;
		}

		return cached.timestamp * INT_1000 <= since;
	}

	/**
	 * Checks whether a Range request's If-Range validator matches the
	 * cached etag, per RFC 9110 section 13.1.5. When If-Range is
	 * present and matches, the server may serve a 206 partial response;
	 * when it does not match, the server must serve a full 200.
	 * @param {object} req - The request object
	 * @param {object} cached - The cached entry
	 * @returns {boolean} True if the If-Range validator matches the cached etag
	 */
	rangeValid(req, cached) {
		const header = req.headers[IF_RANGE];

		if (header === void 0 || cached === void 0 || ETAG in cached === false) {
			return false;
		}

		return this.weakEqual(header, cached.etag);
	}

	/**
	 * Builds a variant-aware cache key from the URI and the request
	 * headers named by the response's Vary header. A wildcard Vary
	 * (Vary: *) means the response is never cacheable.
	 * @param {string} uri - The request URI
	 * @param {object} headers - The request headers
	 * @param {object} responseHeaders - The response headers (for Vary)
	 * @returns {string|undefined} The cache key, or undefined if Vary: *
	 */
	key(uri, headers, responseHeaders) {
		const vary = responseHeaders?.[VARY];

		if (vary === "*") {
			return void 0;
		}

		const dimensions =
			vary === void 0
				? [headers.accept]
				: vary.split(",").map((name) => headers[name.trim().toLowerCase()] ?? EMPTY);

		// Always include the configured vary headers (e.g. authorization,
		// cookie) so authenticated content is never served across users
		// when the application forgets to set Vary.
		const always = this.varyHeaders.map((name) => headers[name] ?? EMPTY);

		return this.hash(uri, [...dimensions, ...always].join(","));
	}

	/**
	 * Express middleware that caches GET and HEAD responses and serves
	 * 304 Not Modified for matching conditional requests. Conditional
	 * headers are evaluated for all methods; the 304 body-suppression
	 * behavior applies only to safe methods (GET, HEAD).
	 * @param {object} req - The request object
	 * @param {object} res - The response object
	 * @param {function} next - The next middleware function
	 */
	middleware(req, res, next) {
		const safe = req.method === GET || req.method === HEAD;

		if (safe) {
			const uri = (req.parsed || this.parse(req)).href,
				key = this.key(uri, req.headers),
				cached = key === void 0 ? void 0 : this.cache.get(key);

			res.on(FINISH, () => {
				const headers = res.getHeaders(),
					status = res.statusCode,
					entryKey = this.key(uri, req.headers, headers);

				if (
					entryKey !== void 0 &&
					(status === INT_200 || status === INT_304) &&
					ETAG in headers &&
					this.valid(headers)
				) {
					this.register(entryKey, {
						etag: headers.etag,
						headers: headers,
						// Age is the time the response has been in the cache
						// (RFC 9111 section 5.1): preserve the original
						// response's timestamp so re-registration does not
						// reset the clock.
						timestamp: cached ? cached.timestamp : Math.floor(Date.now() / INT_1000),
						sequence: ++this.sequence,
					});
				}
			});

			if (
				cached !== void 0 &&
				ETAG in cached &&
				RANGE in req.headers === false &&
				this.stale(cached) === false &&
				(this.matches(req.headers[IF_NONE_MATCH], cached.etag) ||
					this.notModifiedSince(req, cached))
			) {
				const headers = structuredClone(cached.headers);

				// A 304 must not describe the (absent) representation:
				// strip content-length and refresh date per RFC 9110
				// section 15.4.5.
				delete headers["content-length"];
				headers.date = new Date().toUTCString();
				// Age is clamped to non-negative per RFC 9111 section 5.1.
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

	/**
	 * Parses a URL string or request object into a URL object for
	 * cache key derivation. Prefers the Host header, falling back to
	 * the server's listening address.
	 * @param {string|object} arg - A URL string or request object
	 * @returns {URL} The parsed URL
	 * @throws {Error} If no host can be determined from a request object
	 */
	parse(arg) {
		if (typeof arg === STRING) {
			return new URL(arg);
		}

		// Prefer the documented Host header; fall back to the server's
		// listening address via the public address() API rather than the
		// undocumented _connectionKey internal.
		const host = arg.headers.host || this.address(arg);

		if (host === void 0 || this.validHost(host) === false) {
			throw new Error("Unable to determine request host for ETag cache key");
		}

		const url = new URL(`http://${host}${arg.url}`);

		return url;
	}

	/**
	 * Validates a host string against the characters permitted in a
	 * URL authority per RFC 9110 section 12.5.1: no spaces, control
	 * characters, or characters that would break URL parsing.
	 * @param {string} arg - The host string to validate
	 * @returns {boolean} True if the host is well-formed
	 */
	validHost(arg) {
		return typeof arg === STRING && arg.length > INT_0 && /^[^\s\x00-\x1f\x7f]+$/.test(arg);
	}

	/**
	 * Resolves the server's listening address from a request object.
	 * @param {object} arg - The request object
	 * @returns {string|undefined} The "address:port" string, or undefined
	 */
	address(arg) {
		const address = arg.socket?.server?.address?.();

		return address === void 0 ? void 0 : `${address.address}:${address.port}`;
	}

	/**
	 * Validates an etag against the quoted-string or weak-quoted-string
	 * grammar from RFC 9110 section 8.8.3.2.
	 * @param {string} arg - The etag to validate
	 * @returns {boolean} True if the etag is well-formed
	 */
	validEtag(arg) {
		return typeof arg === STRING && /^(W\/)?"[^"]*"$/.test(arg);
	}

	/**
	 * Registers a cacheable response under the given key. Skips
	 * non-cloneable header values, malformed etags, and stale entries
	 * (when a newer entry was registered while this response was in
	 * flight).
	 * @param {string} key - The cache key
	 * @param {object} arg - The response state to cache
	 * @param {string} arg.etag - The response etag
	 * @param {object} arg.headers - The response headers
	 * @param {number} arg.timestamp - Unix timestamp in seconds
	 * @param {number} arg.sequence - Monotonic registration sequence number
	 * @returns {ETag} This instance, for chaining
	 */
	register(key, arg) {
		// Skip caching for malformed etags: RFC 9110 section 8.8.3.2
		// requires etags to be quoted strings or weak-quoted strings.
		if (this.validEtag(arg.etag) === false) {
			return this;
		}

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
			.reduce(
				(a, v) => {
					const value = state.headers[v];

					// Bound each cached header value so a single oversized
					// header cannot bloat the cache without limit, and cap
					// the aggregate size so an entry with many headers near
					// the per-value bound cannot exhaust memory either.
					if (
						typeof value === STRING &&
						value.length <= MAX_HEADER_SIZE &&
						a.total + value.length <= MAX_HEADERS_SIZE
					) {
						a[v] = value;
						a.total += value.length;
					}

					return a;
				},
				{ total: INT_0 },
			);

		delete state.headers.total;

		this.cache.set(key, state);

		return this;
	}

	/**
	 * Checks whether a response's cache-control headers permit caching.
	 * Parses the directive list rather than substring matching, so
	 * directives are checked by name and parameterized values are
	 * honored.
	 * @param {object} headers - The response headers
	 * @returns {boolean} True if the response may be cached
	 */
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

/**
 * Creates an ETag cache instance.
 * @param {object} [options={}] - Configuration options
 * @param {number} [options.cacheSize=1000] - Maximum number of cache entries
 * @param {number} [options.cacheTTL=0] - Cache entry time-to-live in milliseconds (0 = no expiry)
 * @param {string} [options.mimetype="text/plain"] - Default mimetype used when hashing bodies
 * @returns {ETag} A new ETag instance with bound middleware
 */
function etag({
	cacheSize = INT_DEFAULT_CACHE,
	cacheTTL = INT_0,
	mimetype = TEXT_PLAIN,
	varyHeaders = DEFAULT_VARY_HEADERS,
} = {}) {
	return new ETag(cacheSize, cacheTTL, mimetype, varyHeaders);
}

exports.ETag = ETag;
exports.etag = etag;
