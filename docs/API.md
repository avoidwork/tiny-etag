# API Reference

## `etag({cacheSize, cacheTTL, mimetype})`

Creates an ETag cache instance.

### Parameters

- `options` {Object} (default: `{}`) - Configuration options
  - `cacheSize` {number} (default: `1000`) - Maximum number of cache entries
  - `cacheTTL` {number} (default: `0`) - Cache entry time-to-live in milliseconds (`0` = no expiry)
  - `mimetype` {string} (default: `"text/plain"`) - Default mimetype used when hashing bodies

### Returns

{ETag} - A new ETag instance with bound middleware

### Example

```javascript
import {etag} from "tiny-etag";

const etags = etag({cacheSize: 500});
const router = SomeRouter(); /* express.js compatible router */

router.use(etags.middleware);

router.get("/", (req, res) => {
    const body = "Hello World!";

    res.writeHead(200, {"content-type": "text/plain", "etag": etags.create(body)});
    res.end(body);
});
```

## `ETag` class

The `ETag` class is exported for direct construction. The `middleware` property is bound in the constructor, so both `etag()` and `new ETag()` produce a usable instance.

### `create(arg = "", mimetype = this.mimetype)`

Creates a quoted ETag string for the given value.

- `arg` {*} - The value to hash (string or serializable object)
- `mimetype` {string} - Mimetype to include in the hash input

**Returns:** {string} - A quoted ETag string

### `hash(arg = "", mimetype = this.mimetype)`

Hashes the value and mimetype into a base64 digest. Circular or non-serializable structures fall back to `String(arg)` so hashing always completes.

- `arg` {*} - The value to hash
- `mimetype` {string} - Mimetype to include in the hash input

**Returns:** {string} - Base64-encoded SHA256 digest

### `keep(arg)`

Checks whether a header name is cacheable.

- `arg` {string} - Lowercased header name

**Returns:** {boolean} - True if the header should be cached

Cacheable headers: `cache-control`, `content-location`, `content-type`, `date`, `etag`, `expires`, `vary`.

### `matches(header, etag)`

Matches an `If-None-Match` header value against a cached etag, supporting comma-separated lists, the wildcard, and weak comparison per RFC 9110.

- `header` {string|undefined} - The If-None-Match header value
- `etag` {string} - The cached etag to match against

**Returns:** {boolean} - True if the header matches the etag

### `weakEqual(a, b)`

Compares two etags using weak comparison: the `W/` prefix is ignored, so `W/"abc"` and `"abc"` represent the same entity.

- `a` {string} - The first etag
- `b` {string} - The second etag

**Returns:** {boolean} - True if the etags are weakly equal

### `notModifiedSince(req, cached)`

Checks whether a request's `If-Modified-Since` header indicates the cached resource is unmodified, per RFC 9110.

- `req` {object} - The request object
- `cached` {object} - The cached entry

**Returns:** {boolean} - True if the resource is unmodified since the given date

### `rangeValid(req, cached)`

Checks whether a Range request's `If-Range` validator matches the cached etag, per RFC 9110. When `If-Range` is present and matches, the server may serve a 206 partial response; when it does not match, the server must serve a full 200.

- `req` {object} - The request object
- `cached` {object} - The cached entry

**Returns:** {boolean} - True if the If-Range validator matches the cached etag

### `stale(cached)`

Checks whether a cached entry is stale based on its `Expires` header, per RFC 9111. A response with `Expires` in the past is stale and must not be served without revalidation.

- `cached` {object} - The cached entry

**Returns:** {boolean} - True if the entry is stale

### `revalidate(cached)`

Builds a conditional revalidation request from a cached entry, attaching `If-None-Match` (and `If-Modified-Since` when available) so the origin can confirm the entry is still fresh.

- `cached` {object} - The cached entry

**Returns:** {object} - Headers to attach to a revalidation request

### `key(uri, headers, responseHeaders)`

Builds a variant-aware cache key from the URI and the request headers named by the response's `Vary` header. A wildcard `Vary` (`Vary: *`) means the response is never cacheable.

- `uri` {string} - The request URI
- `headers` {object} - The request headers
- `responseHeaders` {object} - The response headers (for Vary)

**Returns:** {string|undefined} - The cache key, or undefined if `Vary: *`

### `middleware(req, res, next)`

Express middleware that caches GET and HEAD responses and serves 304 Not Modified for matching conditional requests. Conditional headers are evaluated for all methods; the 304 body-suppression behavior applies only to safe methods (GET, HEAD).

- `req` {object} - The request object
- `res` {object} - The response object
- `next` {function} - The next middleware function

### `parse(arg)`

Parses a URL string or request object into a URL object for cache key derivation. Prefers the `Host` header, falling back to the server's listening address.

- `arg` {string|object} - A URL string or request object

**Returns:** {URL} - The parsed URL

**Throws:** {Error} - If no host can be determined from a request object

### `address(arg)`

Resolves the server's listening address from a request object.

- `arg` {object} - The request object

**Returns:** {string|undefined} - The `"address:port"` string, or undefined

### `register(key, arg)`

Registers a cacheable response under the given key. Skips non-cloneable header values, malformed etags, and stale entries (when a newer entry was registered while this response was in flight).

- `key` {string} - The cache key
- `arg` {object} - The response state to cache
  - `arg.etag` {string} - The response etag
  - `arg.headers` {object} - The response headers
  - `arg.timestamp` {number} - Unix timestamp in seconds
  - `arg.sequence` {number} - Monotonic registration sequence number

**Returns:** {ETag} - This instance, for chaining

### `valid(headers)`

Checks whether a response's cache-control headers permit caching. Parses the directive list rather than substring matching, so directives are checked by name and parameterized values are honored.

- `headers` {object} - The response headers

**Returns:** {boolean} - True if the response may be cached

### `validEtag(arg)`

Validates an etag against the quoted-string or weak-quoted-string grammar from RFC 9110.

- `arg` {string} - The etag to validate

**Returns:** {boolean} - True if the etag is well-formed