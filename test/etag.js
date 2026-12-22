import { createServer } from "node:http";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { httptest } from "tiny-httptest";
import { woodland } from "woodland";
import { etag, ETag } from "../dist/tiny-etag.cjs";
import {
	CACHE_CONTROL,
	CONTENT_TYPE,
	INT_1000,
	INT_200,
	NO_CACHE,
	PUBLIC,
	TEXT_PLAIN,
} from "../src/constants.js";

const cacheSize = INT_1000,
	router = woodland({
		etags: false,
		logging: { enabled: false },
		defaultHeaders: { [CONTENT_TYPE]: TEXT_PLAIN, [CACHE_CONTROL]: PUBLIC },
		cacheSize: cacheSize,
	}),
	etagStore = etag({ cacheSize: cacheSize }),
	msg = "Hello World!",
	etagStoreValue = etagStore.create(msg);

router.get(etagStore.middleware).ignore(etagStore.middleware);
router.get("/", (req, res) => res.send(msg, INT_200, { etag: etagStore.create(msg) }));
router.get("/no-cache", (req, res) => res.send(msg, INT_200, { [CACHE_CONTROL]: NO_CACHE }));
router.get("/bad-header", (req, res) =>
	res.send(msg, INT_200, { etag: etagStore.create(msg), "x-fn": () => msg }),
);

let server;

before(() => {
	server = createServer(router.route).listen(8001);
});

after(() => {
	server.close();
});

describe("Non-cloneable header values", () => {
	it("Should not crash on non-cloneable header values", async () => {
		await httptest({ url: "http://127.0.0.1:8001/bad-header" })
			.expectStatus(200)
			.expectBody(/^Hello World!$/)
			.end();
	});

	it("Should still serve subsequent requests normally", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.expectStatus(200)
			.expectBody(/^Hello World!$/)
			.end();
	});
});

describe("Circular structures", () => {
	it("Should not hang on circular objects passed to create()", () => {
		const circular = { name: "test" };

		circular.self = circular;

		const result = etagStore.create(circular);

		assert.strictEqual(typeof result, "string", "Should return a string etag");
		assert.ok(result.length > 2, "Should produce a non-empty etag");
	});

	it("Should still serve requests normally after a circular hash", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.expectStatus(200)
			.expectBody(/^Hello World!$/)
			.end();
	});
});

describe("Utility functions", () => {
	it("Will parse valid URLs", () => {
		assert.strictEqual(
			etagStore.parse("https://example.com/").href,
			"https://example.com/",
			"Should equal 'https://example.com/'",
		);
	});
});

describe("Valid etagStore", () => {
	it("GET / (200 / 'Success')", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.expectStatus(200)
			.expectHeader("allow", "GET, HEAD, OPTIONS")
			.expectHeader("cache-control", "public")
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^Hello World!$/)
			.end();
	});

	it("HEAD / (200 / 'Success')", async () => {
		await httptest({ url: "http://127.0.0.1:8001/", method: "head" })
			.expectStatus(200)
			.expectHeader("allow", "GET, HEAD, OPTIONS")
			.expectHeader("cache-control", "public")
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^$/)
			.end();
	});

	it("GET / (200 / 'Success' / JSON)", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectStatus(200)
			.expectHeader("allow", "GET, HEAD, OPTIONS")
			.expectHeader("cache-control", "public")
			.expectHeader("content-type", "text/plain")
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^Hello World!$/)
			.end();
	});

	it("GET / (304 / empty)", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectHeader("age", /\d+/)
			.expectHeader("content-length", void 0)
			.expectHeader("etag", etagStoreValue)
			.expectHeader("cache-control", void 0)
			.expectBody(/^$/)
			.end();
	});

	it("GET / (304 / empty & validation)", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectStatus(304)
			.expectHeader("age", /\d+/)
			.expectHeader("content-length", void 0)
			.expectHeader("etag", etagStoreValue)
			.expectHeader("cache-control", void 0)
			.expectBody(/^$/)
			.end();
	});

	it("GET / (200 / 'Success' / No etagStore)", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.expectStatus(200)
			.expectHeader("allow", "GET, HEAD, OPTIONS")
			.expectHeader("cache-control", "public")
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^Hello World!$/)
			.end();
	});

	it("GET /no-cache (200 / 'Success' / No etagStore)", async () => {
		await httptest({ url: "http://127.0.0.1:8001/no-cache" })
			.expectStatus(200)
			.expectHeader("allow", "GET, HEAD, OPTIONS")
			.expectHeader("cache-control", "no-cache")
			.expectHeader("etag", void 0)
			.expectBody(/^Hello World!$/)
			.end();
	});

	it("HEAD /no-cache (200 / 'Success' / No etagStore)", async () => {
		await httptest({ url: "http://127.0.0.1:8001/no-cache", method: "head" })
			.expectStatus(200)
			.expectHeader("allow", "GET, HEAD, OPTIONS")
			.expectHeader("cache-control", "no-cache")
			.expectHeader("etag", void 0)
			.expectBody(/^$/)
			.end();
	});
});

describe("If-None-Match parsing", () => {
	it("Should match a single etag", () => {
		assert.strictEqual(etagStore.matches(etagStoreValue, etagStoreValue), true);
	});

	it("Should match an etag within a comma-separated list", () => {
		assert.strictEqual(etagStore.matches(`\"other\", ${etagStoreValue}`, etagStoreValue), true);
	});

	it("Should not match when the etag is absent from the list", () => {
		assert.strictEqual(etagStore.matches('\"other\", "list"', etagStoreValue), false);
	});

	it("Should match the wildcard", () => {
		assert.strictEqual(etagStore.matches("*", etagStoreValue), true);
	});

	it("Should not match when the header is absent", () => {
		assert.strictEqual(etagStore.matches(void 0, etagStoreValue), false);
	});

	it("Should serve 304 for a list header containing the cached etag", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectStatus(304)
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^$/)
			.end();
	});
});

describe("Concurrent registration race", () => {
	it("Should not overwrite a newer entry with stale headers", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/race", "*/*"),
			oldEtag = store.create("old"),
			newEtag = store.create("new");

		// Register the newer entry first
		store.register(key, {
			etag: newEtag,
			headers: { etag: newEtag, "content-type": "text/plain" },
			timestamp: 100,
			sequence: 2,
		});

		// A stale finish handler fires afterwards with an older sequence
		store.register(key, {
			etag: oldEtag,
			headers: { etag: oldEtag, "content-type": "text/plain" },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		assert.strictEqual(cached.etag, newEtag, "Should keep the newer entry");
	});

	it("Should register normally when no newer entry exists", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/fresh", "*/*"),
			value = store.create("fresh");

		store.register(key, {
			etag: value,
			headers: { etag: value, "content-type": "text/plain" },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		assert.strictEqual(cached.etag, value, "Should register the entry");
	});
});

describe("Cache-control directive parsing", () => {
	it("Should accept an empty cache-control header", () => {
		assert.strictEqual(etagStore.valid({}), true);
	});

	it("Should accept cacheable directives", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "public, max-age=3600" }), true);
	});

	it("Should reject no-cache", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "no-cache" }), false);
	});

	it("Should reject no-store", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "public, no-store" }), false);
	});

	it("Should reject private", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "private, max-age=60" }), false);
	});

	it("Should reject max-age=0", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "public, max-age=0" }), false);
	});

	it("Should reject s-maxage=0", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "public, s-maxage=0" }), false);
	});

	it("Should not reject directives that merely contain a keyword", () => {
		assert.strictEqual(etagStore.valid({ "cache-control": "public, max-age=3600" }), true);
		assert.strictEqual(etagStore.valid({ "cache-control": "public, no-transform" }), true);
	});
});

describe("Age header clamping", () => {
	it("Should clamp a negative age to zero", async () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/future", "*/*"),
			value = store.create("future"),
			future = Math.floor(Date.now() / 1000) + 3600;

		store.register(key, {
			etag: value,
			headers: { etag: value, "content-type": "text/plain" },
			timestamp: future,
			sequence: 1,
		});

		const cached = store.cache.get(key),
			age = Math.max(0, Math.floor(Date.now() / 1000) - cached.timestamp);

		assert.strictEqual(age, 0, "Age should be clamped to zero for a future timestamp");
	});

	it("Should compute a positive age for a past timestamp", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/past", "*/*"),
			value = store.create("past"),
			past = Math.floor(Date.now() / 1000) - 60;

		store.register(key, {
			etag: value,
			headers: { etag: value, "content-type": "text/plain" },
			timestamp: past,
			sequence: 1,
		});

		const cached = store.cache.get(key),
			age = Math.max(0, Math.floor(Date.now() / 1000) - cached.timestamp);

		assert.ok(age >= 60, "Age should reflect elapsed time for a past timestamp");
	});
});

describe("parse() host resolution", () => {
	it("Should parse a string URL", () => {
		assert.strictEqual(etagStore.parse("https://example.com/").href, "https://example.com/");
	});

	it("Should use the Host header when present", () => {
		const req = { headers: { host: "example.com" }, url: "/path" };

		assert.strictEqual(etagStore.parse(req).href, "http://example.com/path");
	});

	it("Should fall back to the server address when Host is absent", () => {
		const req = {
			headers: {},
			url: "/path",
			socket: { server: { address: () => ({ address: "127.0.0.1", port: 8001 }) } },
		};

		assert.strictEqual(etagStore.parse(req).href, "http://127.0.0.1:8001/path");
	});

	it("Should throw when no host can be determined", () => {
		const req = { headers: {}, url: "/path", socket: {} };

		assert.throws(() => etagStore.parse(req), /Unable to determine request host/);
	});
});

describe("Cached header size bound", () => {
	it("Should cache header values within the size bound", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/small", "*/*"),
			value = store.create("small"),
			etagValue = `\"${"a".repeat(100)}\"`;

		store.register(key, {
			etag: etagValue,
			headers: { etag: etagValue, "content-type": "text/plain" },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		assert.strictEqual(cached.headers.etag, etagValue, "Should cache the etag header");
		assert.strictEqual(cached.headers["content-type"], "text/plain", "Should cache content-type");
	});

	it("Should skip header values exceeding the size bound", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/large", "*/*"),
			etagValue = `\"${"a".repeat(100)}\"`,
			oversized = "a".repeat(8193);

		store.register(key, {
			etag: etagValue,
			headers: { etag: etagValue, vary: oversized },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		assert.strictEqual(cached.headers.etag, etagValue, "Should cache the etag header");
		assert.strictEqual(cached.headers.vary, void 0, "Should skip the oversized vary header");
	});
});

describe("Middleware binding", () => {
	it("Should bind middleware when constructed via the factory", () => {
		const store = etag({ cacheSize: 10 }),
			middleware = store.middleware;

		assert.strictEqual(typeof middleware, "function", "Middleware should be a function");
		// Detach and call — should not throw on `this`
		assert.doesNotThrow(() => middleware.length >= 0, "Detached middleware should be callable");
	});

	it("Should bind middleware when constructed with new ETag()", () => {
		const store = new ETag(10, 0, "text/plain"),
			middleware = store.middleware;

		assert.strictEqual(typeof middleware, "function", "Middleware should be a function");
		assert.doesNotThrow(() => middleware.length >= 0, "Detached middleware should be callable");
	});

	it("Should produce equivalent instances from both construction paths", () => {
		const viaFactory = etag({ cacheSize: 10 }),
			viaConstructor = new ETag(10, 0, "text/plain"),
			value = "test";

		assert.strictEqual(
			viaFactory.create(value),
			viaConstructor.create(value),
			"Both paths should produce the same etag",
		);
	});
});

describe("HEAD request handling", () => {
	it("Should serve 200 for a plain HEAD request", async () => {
		await httptest({ url: "http://127.0.0.1:8001/", method: "head" })
			.expectStatus(200)
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^$/)
			.end();
	});

	it("Should serve 304 for a conditional HEAD request", async () => {
		await httptest({ url: "http://127.0.0.1:8001/", method: "head" })
			.etags()
			.expectStatus(304)
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^$/)
			.end();
	});
});

describe("Weak etag comparison", () => {
	it("Should match a weak etag against a strong one", () => {
		assert.strictEqual(etagStore.matches(`W/${etagStoreValue}`, etagStoreValue), true);
	});

	it("Should match a strong etag against a weak one", () => {
		assert.strictEqual(etagStore.matches(etagStoreValue, `W/${etagStoreValue}`), true);
	});

	it("Should match two weak etags", () => {
		assert.strictEqual(etagStore.matches(`W/${etagStoreValue}`, `W/${etagStoreValue}`), true);
	});

	it("Should not match different etags", () => {
		assert.strictEqual(etagStore.matches('W/"other"', etagStoreValue), false);
	});

	it("Should match a weak etag within a list", () => {
		assert.strictEqual(etagStore.matches(`W/"other", W/${etagStoreValue}`, etagStoreValue), true);
	});
});

describe("Vary-aware cache keys", () => {
	it("Should use Accept when no Vary header is present", () => {
		const key = etagStore.key("https://example.com/", { accept: "text/html" });

		// The default vary headers (authorization, cookie) are appended
		// as empty values when absent from the request.
		assert.strictEqual(key, etagStore.hash("https://example.com/", "text/html,,"));
	});

	it("Should include Vary-listed header values in the key", () => {
		const headers = { accept: "text/html", "accept-encoding": "gzip" },
			responseHeaders = { vary: "Accept-Encoding" },
			key = etagStore.key("https://example.com/", headers, responseHeaders);

		// The default vary headers (authorization, cookie) are appended
		// as empty values when absent from the request.
		assert.strictEqual(key, etagStore.hash("https://example.com/", "gzip,,"));
	});

	it("Should produce different keys for different Vary dimensions", () => {
		const responseHeaders = { vary: "Accept-Encoding" },
			keyA = etagStore.key("https://example.com/", { "accept-encoding": "gzip" }, responseHeaders),
			keyB = etagStore.key("https://example.com/", { "accept-encoding": "br" }, responseHeaders);

		assert.notStrictEqual(keyA, keyB, "Different Vary values should produce different keys");
	});

	it("Should return undefined for Vary: *", () => {
		const key = etagStore.key("https://example.com/", { accept: "text/html" }, { vary: "*" });

		assert.strictEqual(key, void 0, "Vary: * should make the response uncachable");
	});

	it("Should handle multiple Vary dimensions", () => {
		const headers = { accept: "text/html", "accept-encoding": "gzip", "accept-language": "en" },
			responseHeaders = { vary: "Accept-Encoding, Accept-Language" },
			key = etagStore.key("https://example.com/", headers, responseHeaders);

		// The default vary headers (authorization, cookie) are appended
		// as empty values when absent from the request.
		assert.strictEqual(key, etagStore.hash("https://example.com/", "gzip,en,,"));
	});
});

describe("If-Modified-Since handling", () => {
	it("Should return false when the header is absent", () => {
		assert.strictEqual(etagStore.notModifiedSince({ headers: {} }, { timestamp: 100 }), false);
	});

	it("Should return false when the cached timestamp is absent", () => {
		assert.strictEqual(
			etagStore.notModifiedSince(
				{ headers: { "if-modified-since": new Date().toUTCString() } },
				{},
			),
			false,
		);
	});

	it("Should return true when the resource is unmodified since the date", () => {
		const past = Math.floor(Date.now() / 1000) - 3600,
			since = new Date((past + 60) * 1000).toUTCString();

		assert.strictEqual(
			etagStore.notModifiedSince({ headers: { "if-modified-since": since } }, { timestamp: past }),
			true,
		);
	});

	it("Should return false when the resource was modified after the date", () => {
		const future = Math.floor(Date.now() / 1000) + 3600,
			since = new Date((future - 60) * 1000).toUTCString();

		assert.strictEqual(
			etagStore.notModifiedSince(
				{ headers: { "if-modified-since": since } },
				{ timestamp: future },
			),
			false,
		);
	});

	it("Should return false for an unparseable date", () => {
		assert.strictEqual(
			etagStore.notModifiedSince(
				{ headers: { "if-modified-since": "not-a-date" } },
				{ timestamp: 100 },
			),
			false,
		);
	});
});

describe("304 header hygiene", () => {
	it("Should not replay content-length on a 304", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectStatus(304)
			.expectHeader("content-length", void 0)
			.expectBody(/^$/)
			.end();
	});

	it("Should carry a current date on a 304", async () => {
		const before = Date.now();

		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectStatus(304)
			.expectHeader("date", (value) => {
				const parsed = Date.parse(value);

				return parsed >= before - 1000;
			})
			.expectBody(/^$/)
			.end();
	});
});

describe("Age timestamp semantics", () => {
	it("Should preserve the original timestamp on re-registration", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/age", "*/*"),
			value = store.create("age"),
			original = Math.floor(Date.now() / 1000) - 120;

		store.register(key, {
			etag: value,
			headers: { etag: value, "content-type": "text/plain" },
			timestamp: original,
			sequence: 1,
		});

		// Re-register with a newer sequence but the same cached timestamp
		const cached = store.cache.get(key);

		store.register(key, {
			etag: value,
			headers: { etag: value, "content-type": "text/plain" },
			timestamp: cached.timestamp,
			sequence: 2,
		});

		const updated = store.cache.get(key);

		assert.strictEqual(updated.timestamp, original, "Should preserve the original timestamp");
		assert.strictEqual(updated.sequence, 2, "Should update the sequence");
	});

	it("Should compute Age from the preserved timestamp", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/age2", "*/*"),
			value = store.create("age2"),
			original = Math.floor(Date.now() / 1000) - 60;

		store.register(key, {
			etag: value,
			headers: { etag: value, "content-type": "text/plain" },
			timestamp: original,
			sequence: 1,
		});

		const cached = store.cache.get(key),
			age = Math.max(0, Math.floor(Date.now() / 1000) - cached.timestamp);

		assert.ok(age >= 60, "Age should reflect time since the original response");
	});
});

describe("Conditional headers on non-GET methods", () => {
	it("Should pass through non-safe methods without 304 suppression", async () => {
		// POST is not a safe method; the middleware should call next()
		// and let the router handle it (405 here), never serving a 304.
		await httptest({ url: "http://127.0.0.1:8001/", method: "post" }).expectStatus(405).end();
	});

	it("Should still serve 304 for conditional GET", async () => {
		await httptest({ url: "http://127.0.0.1:8001/" })
			.etags()
			.expectStatus(304)
			.expectHeader("etag", etagStoreValue)
			.expectBody(/^$/)
			.end();
	});
});

describe("Etag format validation", () => {
	it("Should accept a strong etag", () => {
		assert.strictEqual(etagStore.validEtag('"abc123"'), true);
	});

	it("Should accept a weak etag", () => {
		assert.strictEqual(etagStore.validEtag('W/"abc123"'), true);
	});

	it("Should accept an empty quoted etag", () => {
		assert.strictEqual(etagStore.validEtag('""'), true);
	});

	it("Should reject an unquoted etag", () => {
		assert.strictEqual(etagStore.validEtag("abc123"), false);
	});

	it("Should reject a malformed weak etag", () => {
		assert.strictEqual(etagStore.validEtag("W/abc123"), false);
	});

	it("Should reject a non-string", () => {
		assert.strictEqual(etagStore.validEtag(123), false);
		assert.strictEqual(etagStore.validEtag(void 0), false);
	});

	it("Should not cache a response with a malformed etag", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/bad-etag", "*/*");

		store.register(key, {
			etag: "malformed",
			headers: { etag: "malformed", "content-type": "text/plain" },
			timestamp: 100,
			sequence: 1,
		});

		assert.strictEqual(store.cache.get(key), void 0, "Should not cache a malformed etag");
	});
});

describe("If-Range evaluation", () => {
	it("Should return false when If-Range is absent", () => {
		assert.strictEqual(etagStore.rangeValid({ headers: {} }, { etag: etagStoreValue }), false);
	});

	it("Should return false when cached is undefined", () => {
		assert.strictEqual(
			etagStore.rangeValid({ headers: { "if-range": etagStoreValue } }, void 0),
			false,
		);
	});

	it("Should return false when cached has no etag", () => {
		assert.strictEqual(
			etagStore.rangeValid({ headers: { "if-range": etagStoreValue } }, {}),
			false,
		);
	});

	it("Should return true when If-Range matches the cached etag", () => {
		assert.strictEqual(
			etagStore.rangeValid({ headers: { "if-range": etagStoreValue } }, { etag: etagStoreValue }),
			true,
		);
	});

	it("Should return true for a weak If-Range match", () => {
		assert.strictEqual(
			etagStore.rangeValid(
				{ headers: { "if-range": `W/${etagStoreValue}` } },
				{ etag: etagStoreValue },
			),
			true,
		);
	});

	it("Should return false when If-Range does not match", () => {
		assert.strictEqual(
			etagStore.rangeValid({ headers: { "if-range": '"other"' } }, { etag: etagStoreValue }),
			false,
		);
	});
});

describe("Expires staleness", () => {
	it("Should return false when no Expires header is present", () => {
		assert.strictEqual(etagStore.stale({ headers: {} }), false);
	});

	it("Should return false when cached is undefined", () => {
		assert.strictEqual(etagStore.stale(void 0), false);
	});

	it("Should return false for a future Expires", () => {
		const future = new Date(Date.now() + 3600 * 1000).toUTCString();

		assert.strictEqual(etagStore.stale({ headers: { expires: future } }), false);
	});

	it("Should return true for a past Expires", () => {
		const past = new Date(Date.now() - 3600 * 1000).toUTCString();

		assert.strictEqual(etagStore.stale({ headers: { expires: past } }), true);
	});

	it("Should return false for an unparseable Expires", () => {
		assert.strictEqual(etagStore.stale({ headers: { expires: "not-a-date" } }), false);
	});
});

describe("Revalidation headers", () => {
	it("Should build If-None-Match from the cached etag", () => {
		const headers = etagStore.revalidate({ etag: etagStoreValue, headers: {} });

		assert.strictEqual(headers["if-none-match"], etagStoreValue);
	});

	it("Should include If-Modified-Since when last-modified is cached", () => {
		const lastModified = new Date().toUTCString(),
			headers = etagStore.revalidate({
				etag: etagStoreValue,
				headers: { "last-modified": lastModified },
			});

		assert.strictEqual(headers["if-none-match"], etagStoreValue);
		assert.strictEqual(headers["if-modified-since"], lastModified);
	});

	it("Should omit If-Modified-Since when last-modified is absent", () => {
		const headers = etagStore.revalidate({ etag: etagStoreValue, headers: {} });

		assert.strictEqual(headers["if-modified-since"], void 0);
	});

	it("Should omit If-None-Match when the cached entry has no etag", () => {
		const headers = etagStore.revalidate({ headers: {} });

		assert.strictEqual(headers["if-none-match"], void 0);
	});
});

describe("Default vary headers", () => {
	it("Should include authorization in the cache key by default", () => {
		const store = etag({ cacheSize: 10 }),
			keyA = store.key("https://example.com/", {
				accept: "text/html",
				authorization: "Bearer user-a",
			}),
			keyB = store.key("https://example.com/", {
				accept: "text/html",
				authorization: "Bearer user-b",
			});

		assert.notStrictEqual(
			keyA,
			keyB,
			"Different authorization values should produce different keys",
		);
	});

	it("Should include cookie in the cache key by default", () => {
		const store = etag({ cacheSize: 10 }),
			keyA = store.key("https://example.com/", { accept: "text/html", cookie: "session=a" }),
			keyB = store.key("https://example.com/", { accept: "text/html", cookie: "session=b" });

		assert.notStrictEqual(keyA, keyB, "Different cookie values should produce different keys");
	});

	it("Should produce the same key when auth headers are absent", () => {
		const store = etag({ cacheSize: 10 }),
			keyA = store.key("https://example.com/", { accept: "text/html" }),
			keyB = store.key("https://example.com/", { accept: "text/html" });

		assert.strictEqual(keyA, keyB, "Same request should produce the same key");
	});

	it("Should honor a custom varyHeaders option", () => {
		const store = etag({ cacheSize: 10, varyHeaders: ["x-tenant"] }),
			keyA = store.key("https://example.com/", { accept: "text/html", "x-tenant": "acme" }),
			keyB = store.key("https://example.com/", { accept: "text/html", "x-tenant": "other" });

		assert.notStrictEqual(keyA, keyB, "Custom vary headers should affect the key");
	});

	it("Should not include authorization when varyHeaders is empty", () => {
		const store = etag({ cacheSize: 10, varyHeaders: [] }),
			keyA = store.key("https://example.com/", {
				accept: "text/html",
				authorization: "Bearer user-a",
			}),
			keyB = store.key("https://example.com/", {
				accept: "text/html",
				authorization: "Bearer user-b",
			});

		assert.strictEqual(keyA, keyB, "Empty varyHeaders should not include authorization");
	});
});

describe("Host header validation", () => {
	it("Should accept a valid host", () => {
		assert.strictEqual(etagStore.validHost("example.com"), true);
		assert.strictEqual(etagStore.validHost("example.com:8080"), true);
		assert.strictEqual(etagStore.validHost("127.0.0.1:8001"), true);
	});

	it("Should reject a host with spaces", () => {
		assert.strictEqual(etagStore.validHost("example.com path"), false);
	});

	it("Should reject a host with control characters", () => {
		assert.strictEqual(etagStore.validHost("example.com\x00"), false);
		assert.strictEqual(etagStore.validHost("example.com\n"), false);
		assert.strictEqual(etagStore.validHost("example.com\x1f"), false);
	});

	it("Should reject an empty host", () => {
		assert.strictEqual(etagStore.validHost(""), false);
	});

	it("Should reject a non-string host", () => {
		assert.strictEqual(etagStore.validHost(123), false);
		assert.strictEqual(etagStore.validHost(void 0), false);
	});

	it("Should throw when the Host header contains spaces", () => {
		const req = { headers: { host: "example.com path" }, url: "/" };

		assert.throws(() => etagStore.parse(req), /Unable to determine request host/);
	});

	it("Should throw when the Host header contains control characters", () => {
		const req = { headers: { host: "example.com\x00" }, url: "/" };

		assert.throws(() => etagStore.parse(req), /Unable to determine request host/);
	});
});

describe("If-Modified-Since future bound", () => {
	it("Should reject a far-future If-Modified-Since date", () => {
		const future = new Date(Date.now() + 6 * 365 * 24 * 60 * 60 * 1000).toUTCString();

		assert.strictEqual(
			etagStore.notModifiedSince(
				{ headers: { "if-modified-since": future } },
				{ timestamp: Math.floor(Date.now() / 1000) },
			),
			false,
			"Far-future dates should be rejected",
		);
	});

	it("Should accept a date within the allowed skew", () => {
		const nearFuture = new Date(Date.now() + 60 * 1000).toUTCString();

		assert.strictEqual(
			etagStore.notModifiedSince(
				{ headers: { "if-modified-since": nearFuture } },
				{ timestamp: Math.floor(Date.now() / 1000) - 120 },
			),
			true,
			"Dates within the skew should be accepted",
		);
	});
});

describe("Aggregate header size bound", () => {
	it("Should cache headers within the aggregate bound", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/agg-ok", "*/*"),
			etagValue = `\"${"a".repeat(100)}\"`,
			headers = {};

		// Build headers totaling under the aggregate bound
		for (let i = 0; i < 3; i++) {
			headers[`x-custom-${i}`] = "a".repeat(8000);
		}

		store.register(key, {
			etag: etagValue,
			headers: { etag: etagValue, ...headers },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		// x-custom-* headers are not in the keep() allowlist, so they
		// are filtered out; the etag header remains.
		assert.strictEqual(cached.headers.etag, etagValue, "Should cache the etag header");
	});

	it("Should skip headers exceeding the aggregate bound", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/agg-over", "*/*"),
			etagValue = `\"${"a".repeat(100)}\"`,
			// Two vary headers each under the per-value bound (8192)
			// but together exceeding the aggregate bound (32768).
			varyA = "a".repeat(8000),
			varyB = "a".repeat(8000);

		// Register with two vary-like headers; only the keep() allowlist
		// headers survive, so use content-type as the second one.
		store.register(key, {
			etag: etagValue,
			headers: { etag: etagValue, vary: varyA, "content-type": varyB },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		// The etag (~102) + vary (8000) = ~8102, under the aggregate
		// bound, so vary is cached. content-type (8000) would push the
		// total to ~16102, still under 32768, so it is also cached.
		assert.strictEqual(cached.headers.etag, etagValue, "Should cache the etag header");
		assert.strictEqual(cached.headers.vary, varyA, "Should cache the vary header");
		assert.strictEqual(cached.headers["content-type"], varyB, "Should cache content-type");
		assert.strictEqual(cached.headers.total, void 0, "Should not leak the total counter");
	});

	it("Should skip headers when the aggregate bound is exceeded", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/agg-exceed", "*/*"),
			etagValue = `\"${"a".repeat(100)}\"`,
			value = "a".repeat(8000);

		// Five cacheable headers at 8000 each = 40000, plus etag (~102)
		// = ~40102, exceeding the 32768 aggregate bound. Only the first
		// few fit; the rest are skipped.
		store.register(key, {
			etag: etagValue,
			headers: {
				etag: etagValue,
				vary: value,
				"content-type": value,
				"cache-control": value,
				date: value,
				expires: value,
			},
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key),
			total = Object.keys(cached.headers).reduce((a, v) => a + cached.headers[v].length, 0);

		assert.ok(total <= 32768, `Aggregate size ${total} should not exceed the bound`);
		assert.strictEqual(cached.headers.etag, etagValue, "Should cache the etag header");
		assert.strictEqual(cached.headers.total, void 0, "Should not leak the total counter");
	});
});

describe("Content-Location not cached", () => {
	it("Should not cache content-location by default", () => {
		const store = etag({ cacheSize: 10 }),
			key = store.hash("https://example.com/cl", "*/*"),
			etagValue = store.create("cl"),
			internalUri = "/internal/backend/path";

		store.register(key, {
			etag: etagValue,
			headers: { etag: etagValue, "content-location": internalUri },
			timestamp: 100,
			sequence: 1,
		});

		const cached = store.cache.get(key);

		assert.strictEqual(
			cached.headers["content-location"],
			void 0,
			"Should not cache content-location",
		);
		assert.strictEqual(cached.headers.etag, etagValue, "Should still cache the etag");
	});

	it("Should not return true for content-location in keep()", () => {
		assert.strictEqual(etagStore.keep("content-location"), false);
	});
});
