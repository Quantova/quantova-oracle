# Endpoints

The base is `https://oracle.quantova.org`. Every request is a GET. Every response sets `Access-Control-Allow-Origin *`. The values below are illustrative so only the shapes are normative.

## Plain number endpoints

These return a single number as `text/plain` so a data index can read the body directly. The supply numbers are in whole QTOV and the market numbers are in USD.

`GET /v1/supply/total`

```
4571388
```

`GET /v1/supply/circulating`

```
1005603
```

`GET /v1/supply/max`

```
4571388
```

`GET /v1/supply/locked`

```
3565785
```

`GET /v1/market/cap`

```
76461850.73
```

`GET /v1/market/fdv`

```
347589244.37
```

## Price

`GET /v1/market/price`

```json
{
  "asset": "QTOV",
  "price_usd": 76.0334,
  "source": "niox",
  "age_ms": 124
}
```

`price_usd` is the live QTOV last price in USD. `source` is `niox` when the live feed is current and `config` when a fallback is in use. `age_ms` is how long ago the price was last read.

## Circulating detail

`GET /v1/supply/circulating.json`

```json
{
  "asset": "QTOV",
  "circulating_supply": 1005603,
  "total_supply": 4571388,
  "locked_supply": 3565785,
  "excluded": {
    "reserve": { "kind": "frozen", "address": "Q1JEPD...", "balance": 1134857, "locked": 1134857, "spendable": 0, "frozen": true, "circulating": 0 },
    "staking": { "kind": "emission", "pool": 685714, "emitted": 0, "circulating": 0 }
  },
  "as_of": 1798227965,
  "height": 1498220
}
```

`excluded` carries one entry per allocation. `as_of` is a unix time in seconds and `height` is the chain height the reading was taken at.

## Markets

`GET /v1/market/pairs`

```json
{
  "asset": "QTOV",
  "count": 11,
  "pairs": {
    "qtovusdq": { "base": "QTOV", "quote": "USDQ", "last": 76.03, "open": 76, "high": 76.12, "low": 75.99, "change_24h_pct": 0.06, "base_volume": 1726140.48, "quote_volume": 131258702.92, "trades": 30958, "at": 1798227965123 }
  }
}
```

`GET /v1/market/pairs?symbol=qtovusdq`

```json
{
  "symbol": "qtovusdq",
  "base": "QTOV",
  "quote": "USDQ",
  "last": 76.03,
  "open": 76,
  "high": 76.12,
  "low": 75.99,
  "change_24h_pct": 0.06,
  "base_volume": 1726140.48,
  "quote_volume": 131258702.92,
  "trades": 30958,
  "at": 1798227965123
}
```

A symbol that is not a QTOV market returns 404 with the list of markets that are known.

## Summary

`GET /v1/market/summary` and `GET /` return the whole reading.

```json
{
  "chain": "Q-Mainnet-1",
  "asset": "QTOV",
  "height": 1498220,
  "updated": 1798227965,
  "price_usd": 76.0334,
  "price_source": "niox",
  "price_age_ms": 124,
  "total_supply": 4571388,
  "circulating_supply": 1005603,
  "locked_supply": 3565785,
  "max_supply": 4571388,
  "market_cap_usd": 76461850.73,
  "fdv_usd": 347589244.37,
  "tvl_qtov": 0,
  "tvl_usd": 0,
  "breakdown": {},
  "pairs": {}
}
```

Any top level field of the summary can also be read on its own at `/<field>`, for example `GET /circulating_supply`.
