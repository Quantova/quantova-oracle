import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));
const UNIT = BigInt(cfg.native_unit);
const RPC = process.env.RPC ?? cfg.rpc;
const PORT = Number(process.env.ORACLE_PORT ?? cfg.port);
const BIND = process.env.ORACLE_BIND ?? cfg.bind;
const TICKER_URL = cfg.ticker_url ?? "https://niotx.com/md/ticker?symbol=qtov";
const TICKERS_URL = cfg.tickers_url ?? "https://niotx.com/md/tickers";
const PRICE_POLL_MS = Number(cfg.price_poll_ms ?? 250);
const PAIRS_POLL_MS = Number(cfg.pairs_poll_ms ?? 3000);
const FALLBACK_PRICE = Number(process.env.QTOV_PRICE_USD ?? cfg.price_usd ?? 0);

let price = { usd: FALLBACK_PRICE, source: FALLBACK_PRICE ? "config" : "none", at: 0 };
let pairs = {};
let base = { chain: cfg.chain, asset: cfg.asset, updated: 0 };

async function rpc(method, body = {}) {
  const r = await fetch(`${RPC}/v1/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} ${r.status}`);
  return r.json();
}

function toQtov(x) {
  return Number(x / UNIT);
}

function num(x) {
  const v = Number(x);
  return Number.isFinite(v) ? v : null;
}

async function refreshPrice() {
  try {
    const r = await fetch(TICKER_URL, { headers: { accept: "application/json" } });
    if (r.ok) {
      const j = await r.json();
      const t = j.ticker ?? j;
      const c = num(t.c);
      if (c && c > 0) price = { usd: c, source: "niox", at: Date.now() };
    }
  } catch (e) {}
  setTimeout(refreshPrice, PRICE_POLL_MS);
}

async function refreshPairs() {
  try {
    const r = await fetch(TICKERS_URL, { headers: { accept: "application/json" } });
    if (r.ok) {
      const j = await r.json();
      const all = j.tickers ?? j;
      const next = {};
      for (const [sym, t] of Object.entries(all)) {
        if (sym === cfg.asset.toLowerCase() || sym.startsWith(cfg.asset.toLowerCase())) {
          const quote = sym === cfg.asset.toLowerCase() ? "usdt" : sym.slice(cfg.asset.length);
          next[sym] = {
            base: cfg.asset,
            quote: quote.toUpperCase(),
            last: num(t.c),
            open: num(t.o),
            high: num(t.h),
            low: num(t.l),
            change_24h_pct: num(t.P),
            base_volume: num(t.v),
            quote_volume: num(t.q),
            trades: num(t.n),
            at: Date.now(),
          };
        }
      }
      if (Object.keys(next).length) pairs = next;
    }
  } catch (e) {}
  setTimeout(refreshPairs, PAIRS_POLL_MS);
}

async function recompute() {
  const now = Math.floor(Date.now() / 1000);
  const [head, supply, params] = await Promise.all([rpc("head"), rpc("supply"), rpc("chain_params")]);
  const totalSupply = BigInt(supply.supply_quon);
  let circulating = 0n;
  const breakdown = {};
  for (const [name, a] of Object.entries(cfg.allocations)) {
    const acct = await rpc("get_account", { address: a.address });
    const balance = BigInt(acct.balance || "0");
    let spendable = balance;
    let locked = 0n;
    let frozen = false;
    if (a.kind === "locked") {
      const lk = await rpc("get_lock", { address: a.address });
      locked = BigInt(lk.locked || "0");
      spendable = BigInt(lk.spendable || "0");
    } else if (a.kind === "frozen") {
      const fr = await rpc("is_frozen", { address: a.address });
      frozen = fr.frozen === true;
      if (frozen) {
        locked = balance;
        spendable = 0n;
      }
    }
    const contrib = frozen ? 0n : spendable;
    circulating += contrib;
    breakdown[name] = {
      kind: a.kind,
      address: a.address,
      balance: toQtov(balance),
      locked: toQtov(locked),
      spendable: toQtov(spendable),
      frozen,
      circulating: toQtov(contrib),
    };
  }
  const poolInitial = BigInt(cfg.staking_pool_initial);
  const poolNow = BigInt((params.staking && params.staking.staking_pool) || cfg.staking_pool_initial);
  const emitted = poolInitial > poolNow ? poolInitial - poolNow : 0n;
  circulating += emitted;
  breakdown.staking = {
    kind: "emission",
    pool: toQtov(poolNow),
    emitted: toQtov(emitted),
    circulating: toQtov(emitted),
  };

  base = {
    chain: cfg.chain,
    asset: cfg.asset,
    height: head.height,
    updated: now,
    total_supply: toQtov(totalSupply),
    circulating_supply: toQtov(circulating),
    locked_supply: toQtov(totalSupply - circulating),
    max_supply: toQtov(totalSupply),
    tvl_qtov: 0,
    breakdown,
  };
}

function view() {
  const p = price.usd > 0 ? price.usd : null;
  const total = base.total_supply ?? null;
  const circ = base.circulating_supply ?? null;
  return {
    chain: base.chain,
    asset: base.asset,
    height: base.height ?? null,
    updated: base.updated ?? 0,
    price_usd: p,
    price_source: price.source,
    price_age_ms: price.at ? Date.now() - price.at : null,
    total_supply: total,
    circulating_supply: circ,
    locked_supply: base.locked_supply ?? null,
    max_supply: base.max_supply ?? null,
    market_cap_usd: p != null && circ != null ? circ * p : null,
    fdv_usd: p != null && total != null ? total * p : null,
    tvl_qtov: base.tvl_qtov ?? 0,
    tvl_usd: p != null ? (base.tvl_qtov ?? 0) * p : null,
    breakdown: base.breakdown ?? {},
    pairs,
  };
}

async function loop() {
  try {
    await recompute();
  } catch (e) {
    base = { ...base, error: String(e) };
  }
  setTimeout(loop, cfg.poll_ms);
}

refreshPrice();
refreshPairs();
loop();

function sendJson(res, obj, code = 200) {
  res.statusCode = code;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(obj, null, 2));
}

function sendNumber(res, n) {
  res.statusCode = 200;
  res.setHeader("content-type", "text/plain");
  res.end(n == null ? "" : String(n));
}

http
  .createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    const u = new URL(req.url, "http://localhost");
    const path = u.pathname.replace(/\/+$/, "") || "/";
    const snap = view();

    if (path === "/" || path === "/metrics" || path === "/v1/market/summary") {
      sendJson(res, snap);
      return;
    }
    if (path === "/v1/supply/total") return sendNumber(res, snap.total_supply);
    if (path === "/v1/supply/circulating") return sendNumber(res, snap.circulating_supply);
    if (path === "/v1/supply/max") return sendNumber(res, snap.max_supply);
    if (path === "/v1/supply/locked") return sendNumber(res, snap.locked_supply);
    if (path === "/v1/supply/circulating.json")
      return sendJson(res, {
        asset: snap.asset,
        circulating_supply: snap.circulating_supply,
        total_supply: snap.total_supply,
        locked_supply: snap.locked_supply,
        excluded: snap.breakdown,
        as_of: snap.updated,
        height: snap.height,
      });
    if (path === "/v1/market/price")
      return sendJson(res, {
        asset: snap.asset,
        price_usd: snap.price_usd,
        source: snap.price_source,
        age_ms: snap.price_age_ms,
      });
    if (path === "/v1/market/cap") return sendNumber(res, snap.market_cap_usd);
    if (path === "/v1/market/fdv") return sendNumber(res, snap.fdv_usd);
    if (path === "/v1/market/pairs") {
      const sym = u.searchParams.get("symbol");
      if (sym) {
        const one = snap.pairs[sym.toLowerCase()];
        if (!one) return sendJson(res, { error: "unknown_pair", symbol: sym, available: Object.keys(snap.pairs) }, 404);
        return sendJson(res, { symbol: sym.toLowerCase(), ...one });
      }
      return sendJson(res, { asset: snap.asset, count: Object.keys(snap.pairs).length, pairs: snap.pairs });
    }

    const key = path.slice(1);
    if (Object.prototype.hasOwnProperty.call(snap, key)) {
      return sendJson(res, { [key]: snap[key] });
    }
    sendJson(res, { error: "unknown", available: Object.keys(snap) }, 404);
  })
  .listen(PORT, BIND, () => process.stdout.write(`oracle on ${BIND}:${PORT} to ${RPC}\n`));
