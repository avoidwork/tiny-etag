// Hash algorithm for ETag digests
export const BASE64 = "base64";
export const SHA256 = "sha256";
// Cacheable response header names (filtered by ETag#keep)
export const CACHE_CONTROL = "cache-control";
export const CONTENT_LOCATION = "content-location";
export const DATE = "date";
export const ETAG = "etag";
export const EXPIRES = "expires";
export const VARY = "vary";
// Default mimetype used when hashing request/response bodies
export const TEXT_PLAIN = "text/plain";
// Default cache size (1000 entries) when none is provided to etag()
export const INT_DEFAULT_CACHE = 1e3;
// Maximum length (in characters) of a cached header value
export const MAX_HEADER_SIZE = 8192;
// Maximum aggregate length (in characters) of all cached header values per entry
export const MAX_HEADERS_SIZE = 32768;
// Numeric constants: zero, HTTP status codes, and the ms divisor for timestamps
export const INT_0 = 0;
export const INT_200 = 200;
export const INT_304 = 304;
export const INT_1000 = 1000;
// HTTP method and event names
export const GET = "GET";
export const HEAD = "HEAD";
export const FINISH = "finish";
// Request headers that affect ETag matching
export const RANGE = "range";
export const IF_RANGE = "if-range";
export const IF_NONE_MATCH = "if-none-match";
export const IF_MODIFIED_SINCE = "if-modified-since";
// Empty string sentinel
export const EMPTY = "";
// Cache-control directive values that disqualify a response from caching
export const NO_CACHE = "no-cache";
export const NO_STORE = "no-store";
export const PRIVATE = "private";
export const PUBLIC = "public";
export const CONTENT_TYPE = "content-type";
export const MAX_AGE_0 = "max-age=0";
export const S_MAXAGE_0 = "s-maxage=0";
// Type-check sentinel for string values
export const STRING = "string";
// Headers always included in the cache key, regardless of Vary,
// to prevent cross-user cache leakage on authenticated routes
export const DEFAULT_VARY_HEADERS = ["authorization", "cookie"];
// Maximum allowed skew into the future for If-Modified-Since (5 years in ms)
export const MAX_FUTURE_SKEW = 157680000000;
