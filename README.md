# The Quantova oracle

The oracle is the public price and supply surface for Quantova. It reads the native QTOV supply and the locked allocations from a Quantova node, takes the live QTOV price from the NioX market feed, and serves total supply, circulating supply, market cap, and fully diluted value over HTTP as plain JSON. Any wallet, explorer, exchange, or application can read it with no key and no sign up.

The public base is `https://oracle.quantova.org`.

## How it works

The oracle polls a Quantova gateway for the chain head, the native supply, and the balance and lock state of each genesis allocation, and it recomputes the supply view every two seconds. It reads the live QTOV last price from the NioX ticker four times a second so the price it serves is never more than a few hundred milliseconds old. Every QTOV market on NioX is discovered on its own, so a new QTOV pair appears in the feed with no change to the oracle.

Circulating supply is the total supply minus the balances that cannot move at the time of reading. That is the frozen reserve and grants, the locked core and advisor vesting, the treasury, and the part of the staking pool that has not yet been emitted. The breakdown is returned with every reading so the number can be checked account by account.

## Endpoints

Every response sets `Access-Control-Allow-Origin *` so a browser application can read it directly. The plain number endpoints carry `Content-Type text/plain` and the rest carry `Content-Type application/json`.

- `GET /v1/supply/total` the total QTOV supply as a plain number
- `GET /v1/supply/circulating` the circulating QTOV supply as a plain number
- `GET /v1/supply/max` the maximum QTOV supply as a plain number
- `GET /v1/supply/locked` the locked QTOV supply as a plain number
- `GET /v1/supply/circulating.json` the circulating supply with the excluded accounts and the height it was read at
- `GET /v1/market/price` the live QTOV price in USD with its source and its age in milliseconds
- `GET /v1/market/cap` the market cap in USD as a plain number
- `GET /v1/market/fdv` the fully diluted value in USD as a plain number
- `GET /v1/market/pairs` every QTOV market with its last price, change, and volume
- `GET /v1/market/pairs?symbol=qtovusdq` one QTOV market by symbol
- `GET /v1/market/summary` the whole reading in one object
- `GET /` the same object as the summary

The field by field reference is in [docs/endpoints.md](docs/endpoints.md) and the machine readable description is in [openapi.json](openapi.json).

## Price source

The price comes from the NioX market data feed at `https://niotx.com/md`. QTOV trades on NioX against USDQ, USDT, BTC, ETH, WBTC, WETH, TRX, XRP, BNB, ADA, and NIGHT, and the headline price is the QTOV last price in USD. New QTOV markets are picked up on their own.

## Running it

The oracle is a single file with no dependencies beyond Node. It reads `config.json` for the node endpoint, the native unit, the allocation addresses, and the feed settings.

```
node oracle.mjs
```

Set `RPC` to point at a Quantova gateway, `ORACLE_PORT` and `ORACLE_BIND` to change where it listens, and `QTOV_PRICE_USD` to hold a fallback price for when the feed is unreachable.

## Security

The Quantova stack has been independently audited by [NioLabs](https://niolabs.io), and the Quantova cryptography and chain are covered by a live public bug bounty with [HackenProof](https://hackenproof.com/programs/quantova).
