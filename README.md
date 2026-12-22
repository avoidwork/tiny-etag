# tiny-etag

ETag middleware for express.js API compatible routers.

## Using the factory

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

## Testing

Tiny ETag has 100% code coverage with its tests.

```console
---------------|---------|----------|---------|---------|---------------------
File           | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
---------------|---------|----------|---------|---------|---------------------
All files      |     100 |    78.57 |     100 |     100 |                    
 tiny-etag.cjs |     100 |    78.57 |     100 |     100 | 45-49,59,91-109,115
---------------|---------|----------|---------|---------|---------------------
```

## API

See [docs/API.md](https://github.com/avoidwork/tiny-etag/blob/master/docs/API.md) for the full API reference covering the `etag()` factory and every `ETag` method.

### etag({cacheSize: 1000, cacheTTL: 0, mimetype: "text/plain"})
Returns an tiny-etag instance. Cache TTL concerns do not spread with a notification.

### create(arg = ""[, mimetype = "text/plain"])
Creates a strong ETag value from `arg`; a composite `String` is recommended. It's ideal to 

### hash(arg = ""[, mimetype="text/plain"])
Creates a hash of `arg`, uses `create()`

### keep(arg)
Returns a boolean if `arg` should be kept on the cached `Object`

### middleware(req, res, next)
Middleware to be used by an http framework

### parse(arg)
Parses `arg` as a `URL` if it's a `String`, or constructs one if it is a `socket`

### register(url, state)
Adds `url` to the `cache`

### valid(headers)
Returns a `Boolean` indicating if caching is valid based on `cache-control`

## Cache-Control Interpretation

This middleware treats `no-cache` as equivalent to `no-store` — a response
containing either directive is never cached. This is **stricter than RFC 9111
section 5.2.2 requires**, which allows `no-cache` entries to be stored and
served after revalidation. The stricter interpretation is a deliberate
simplification: this middleware has no revalidation path, so honoring
`no-cache` as "revalidate before reuse" would require implementing one.

Similarly, `private` disqualifies a response from caching regardless of cache
type. Per RFC 9111 section 5.2.2.6, `private` only restricts *shared* caches;
a private cache may store it. Since this middleware operates as a shared
cache in front of application responses, disqualifying on `private` is the
safe choice.

Responses are also disqualified when `max-age=0` or `s-maxage=0` is present.

## Documentation

- [API Reference](https://github.com/avoidwork/tiny-etag/blob/master/docs/API.md) — full parameter and return documentation for the factory and every ETag method
- [Architecture](https://github.com/avoidwork/tiny-etag/blob/master/docs/ARCHITECTURE.md) — module structure, request pipeline, cache key derivation, conditional request evaluation, security considerations, and design decisions

## License
Copyright (c) 2023-2026 Jason Mulligan
Licensed under the BSD-3 license
