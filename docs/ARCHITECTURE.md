# Architecture

## Module Structure

```
src/
├── etag.js         # Main ETag cache logic (exports `etag` factory and `ETag` class)
└── constants.js    # Shared constants (header names, status codes, defaults)
```

The `ETag` class carries all cache state and logic. The `etag()` factory is a thin wrapper that constructs an instance with defaults. The `middleware` property is bound in the constructor, so both construction paths produce a usable instance.

## Request Pipeline

The middleware processes requests through this decision tree:

```
┌─────────────────────────────────────────────────────────────┐
│                  middleware(req, res, next)                  │
└─────────────────────┬───────────────────────────────────────┘
                      │
                      ▼
        ┌─────────────────────────────┐
        │  safe method (GET or HEAD)? │
        └───────────┬─────────────────┘
                    │
         ┌──────────┴──────────┐
         │                     │
         ▼                     ▼
    ┌─────────┐         ┌─────────────────────┐
    │ next()  │         │  Derive cache key   │
    │ passthru│         │  (URI + Vary dims)  │
    └─────────┘         └──────────┬──────────┘
                                   │
                    ┌──────────────┴──────────────┐
                    │                             │
                    ▼                             ▼
            ┌─────────────┐              ┌─────────────────┐
            │ Cache hit?  │              │ Register on     │
            │             │              │ finish handler  │
            └──────┬──────┘              └─────────────────┘
                   │
         ┌─────────┴─────────┐
         │                   │
         ▼                   ▼
   ┌──────────┐        ┌──────────┐
   │ 304 path │        │ next()   │
   │ (fresh,  │        │ passthru │
   │  matched)│        └──────────┘
   └──────────┘
```

## Cache Key Derivation

The cache key is a SHA256 hash of the request URI and the values of all request headers named by the response's `Vary` header. When no `Vary` header is present, `Accept` is the default dimension. `Vary: *` makes the response uncachable (the key method returns `undefined`).

## Conditional Request Evaluation

For safe methods (GET, HEAD), the middleware evaluates conditional headers in this order:

1. **If-None-Match**: Parsed as a comma-separated list with wildcard and weak comparison support (RFC 9110)
2. **If-Modified-Since**: Compared against the cached entry's timestamp (RFC 9110)

A 304 is served only when:
- A cache entry exists with a valid etag
- The request is not a Range request
- The entry is not stale (per `Expires`)
- A conditional header matches

## 304 Response Construction

When serving a 304:
- `content-length` is stripped (RFC 9110: a 304 must not describe the absent representation)
- `date` is refreshed to the current time
- `age` is computed from the cached timestamp, clamped to non-negative (RFC 9111)
- `cache-control` is removed from the response

## Cache Registration

Responses are registered on the `finish` event when:
- The status is 200 or 304
- An `etag` header is present
- The etag is well-formed (quoted-string grammar, RFC 9110)
- The cache-control directives permit caching

Registration skips:
- Non-cloneable header values (functions, symbols, class instances)
- Malformed etags
- Stale entries (when a newer entry was registered while this response was in flight)

Header values exceeding `MAX_HEADER_SIZE` (8192 characters) are not cached.

## Staleness and Revalidation

A cached entry is stale when its `Expires` header is in the past (RFC 9111). Stale entries are not served as 304s. The `revalidate()` method builds conditional headers (`If-None-Match`, `If-Modified-Since`) from a stale entry so callers can issue a revalidation request to the origin.

## Security Considerations

1. **SHA256 for cache keys**: Collision-resistant hashing prevents cache poisoning via hash collision
2. **Etag format validation**: Malformed etags are rejected before caching (RFC 9110 quoted-string grammar)
3. **Header size bound**: Cached header values are capped at 8192 characters to prevent memory exhaustion
4. **Sequence numbering**: Monotonic sequence numbers prevent stale cache registration under concurrent requests
5. **No prototype pollution**: Uses `Object.keys()` and bracket notation for header filtering

## Performance Characteristics

| Operation | Time Complexity | Notes |
|-----------|----------------|-------|
| Cache key derivation | O(v) | v = number of Vary dimensions |
| ETag hashing | O(n) | n = input length; SHA256 |
| Cache lookup | O(1) | LRU hash map |
| Cache-control parsing | O(d) | d = number of directives |
| If-None-Match parsing | O(l) | l = number of etags in the list |

## Design Decisions

1. **Bound middleware in constructor**: Both `etag()` and `new ETag()` produce a usable instance
2. **SHA256 over SHA1**: Collision-resistant hashing for cache keys
3. **Weak etag comparison**: `W/` prefix ignored per RFC 9110 for conditional GETs
4. **Directive parsing over substring matching**: Cache-control directives checked by name, not substring
5. **Vary-aware cache keys**: All Vary dimensions included in the key, not just Accept
6. **Sequence-numbered registration**: Newest-writer-wins prevents stale cache overwrites
7. **Stricter no-cache interpretation**: `no-cache` treated as `no-store` (no revalidation path in the hot path)
8. **Age clamped to non-negative**: RFC 9111 requires non-negative Age