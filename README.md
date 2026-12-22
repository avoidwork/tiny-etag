# tiny-etag

[![npm version](https://img.shields.io/npm/v/tiny-etag.svg)](https://www.npmjs.com/package/tiny-etag)
[![npm downloads](https://img.shields.io/npm/dm/tiny-etag.svg)](https://www.npmjs.com/package/tiny-etag)
[![Build Status](https://github.com/avoidwork/tiny-etag/actions/workflows/ci.yml/badge.svg)](https://github.com/avoidwork/tiny-etag/actions/workflows/ci.yml)

ETag middleware for express.js API compatible routers. Caches response state in an LRU and serves `304 Not Modified` for matching conditional requests, saving bandwidth and latency on repeat visits.

## Installation

```bash
npm install tiny-etag
```

## Why

Every API response carries the same headers on every request, even when nothing has changed. `tiny-etag` generates ETags from your response content, caches the response state, and short-circuits conditional requests with a `304` — no body, no re-serialization, no wasted bytes. It handles the parts of RFC 9110/9111 that are easy to get wrong: weak etag comparison, `Vary`-aware cache keys, `If-Modified-Since`, `If-Range`, and cache-control directive parsing.

## Features

- **ETag generation** — SHA256-based, strong or weak, with format validation
- **LRU caching** — bounded cache size and optional TTL
- **Conditional requests** — `If-None-Match` (lists, wildcard, weak comparison), `If-Modified-Since`, `If-Range`
- **Vary-aware cache keys** — all Vary dimensions included, `Vary: *` respected
- **Cache-control parsing** — directive-aware, not substring matching
- **Staleness and revalidation** — `Expires` checked, revalidation headers built for stale entries
- **Safe by default** — header size bounds, sequence-numbered registration, no prototype pollution

## Quick Start

```javascript
import {etag} from "tiny-etag";

const etags = etag({cacheSize: 500});
// Replace with your express.js compatible router
const router = SomeRouter();

router.use(etags.middleware);

router.get("/", (req, res) => {
	const body = "Hello World!";

	res.writeHead(200, {"content-type": "text/plain", "etag": etags.create(body)});
	res.end(body);
});
```

Subsequent requests with a matching `If-None-Match` (or `If-Modified-Since`) header receive a `304` with the cached headers and no body.

## API

The full API reference lives in [docs/API.md](https://github.com/avoidwork/tiny-etag/blob/master/docs/API.md). In brief:

- `etag({cacheSize, cacheTTL, mimetype})` — creates an ETag cache instance
- `create(arg, mimetype)` — generates a quoted ETag string
- `hash(arg, mimetype)` — SHA256 digest of the value
- `middleware(req, res, next)` — the express middleware
- `valid(headers)` — checks cache-control directives
- `register(key, state)` — caches a response
- `parse(arg)` — resolves the request URL for cache keys

## Cache-Control Interpretation

This middleware treats `no-cache` as equivalent to `no-store` — a response containing either directive is never cached. This is **stricter than RFC 9111 section 5.2.2 requires**, which allows `no-cache` entries to be stored and served after revalidation. The stricter interpretation is a deliberate simplification: this middleware has no revalidation path in the hot path, so honoring `no-cache` as "revalidate before reuse" would require implementing one.

Similarly, `private` disqualifies a response from caching regardless of cache type. Per RFC 9111 section 5.2.2.6, `private` only restricts *shared* caches; a private cache may store it. Since this middleware operates as a shared cache in front of application responses, disqualifying on `private` is the safe choice.

Responses are also disqualified when `max-age=0` or `s-maxage=0` is present.

## Security Considerations

### Cache Flooding

The LRU bounds cache *memory*, but not cache *eviction pressure*. The cache key is derived from the request URI and Vary dimensions, so an attacker can generate unbounded distinct keys by varying the URI or Vary-listed header values. With the default `cacheSize` of 1000, an attacker sending 1000 requests with unique URIs evicts all legitimate entries.

**Mitigations:**

- Applications behind untrusted traffic should set a larger `cacheSize` or put a rate limiter in front of the middleware.
- The `varyHeaders` option (default: `["authorization", "cookie"]`) ensures authenticated content is never served across users, but does not bound the key space.
- The Host header is validated (no spaces or control characters), limiting trivial key-space pollution, but URIs remain attacker-controlled.

### Cross-User Cache Leakage

By default, `authorization` and `cookie` header values are always included in the cache key, so authenticated content is never served across users even when the application forgets to set `Vary`. Applications can override this via the `varyHeaders` option.

### Internal URI Disclosure

`Content-Location` is cached by default. If the application sets it to an internal path (e.g. a backend route or filesystem path), that path is cached and potentially served in a 304 response. Applications should avoid setting `Content-Location` to sensitive internal URIs, or remove it from the cached header set.

## Documentation

- [API Reference](https://github.com/avoidwork/tiny-etag/blob/master/docs/API.md) — full parameter and return documentation for the factory and every ETag method
- [Architecture](https://github.com/avoidwork/tiny-etag/blob/master/docs/ARCHITECTURE.md) — module structure, request pipeline, cache key derivation, conditional request evaluation, security considerations, and design decisions

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feat/amazing-feature`)
3. Make your changes
4. Run tests (`npm test`)
5. Commit your changes (`git commit -m 'feat: add amazing feature'`)
6. Push to the branch (`git push origin feat/amazing-feature`)
7. Open a Pull Request

## License

Copyright (c) 2026 Jason Mulligan
Licensed under the BSD-3 license