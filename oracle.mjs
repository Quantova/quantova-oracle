import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));

const UNIT = BigInt(cfg.native_unit);
const PRICE = Number(process.env.QTOV_PRICE_USD ?? cfg.price_usd ?? 0);
const RPC = process.env.RPC ?? cfg.rpc;
const PORT = Number(process.env.ORACLE_PORT ?? cfg.port);
const BIND = process.env.ORACLE_BIND ?? cfg.bind;

async function rpc(method, body = {}) {
  const r = await fetch(`${RPC}/v1/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} ${r.status}`);
  return r.json();
}

function unlockedFraction(a, now) {
  const cliff = cfg.genesis_time + (a.cliff_months ?? 0) * cfg.month_seconds;
  const end = cfg.genesis_time + (a.end_months ?? 0) * cfg.month_seconds;
  switch (a.kind) {
    case "liquid":
      return 1;
    case "bonded":
    case "governance":
      return 0;
    case "emission":
      if (end <= cfg.genesis_time) return 1;
      return Math.min(1, Math.max(0, (now - cfg.genesis_time) / (end - cfg.genesis_time)));
    case "vesting":
      if (now < cliff) return 0;
      if (now >= end || end <= cliff) return 1;
      return (now - cliff) / (end - cliff);
    default:
      return 0;
  }
}

function toQtov(x) {
  return Number(x / UNIT);
}

let snapshot = { chain: cfg.chain, asset: cfg.asset, updated: 0 };

async function recompute() {
  const now = Math.floor(Date.now() / 1000);
  const [head, supply] = await Promise.all([rpc("head"), rpc("supply")]);
  const totalSupply = BigInt(supply.supply_quon);

  let circulating = 0n;
  const breakdown = {};
  for (const [name, a] of Object.entries(cfg.allocations)) {
    const total = BigInt(a.qtov) * UNIT;
    const unlocked = (total * BigInt(Math.round(unlockedFraction(a, now) * 1e6))) / 1000000n;
    circulating += unlocked;
    breakdown[name] = { kind: a.kind, total: a.qtov, unlocked: toQtov(unlocked) };
  }

  const tvl = 0n;
  snapshot = {
    chain: cfg.chain,
    asset: cfg.asset,
    height: head.height,
    updated: now,
    price_usd: PRICE,
    total_supply: toQtov(totalSupply),
    circulating_supply: toQtov(circulating),
    locked_supply: toQtov(totalSupply - circulating),
    market_cap_usd: PRICE ? toQtov(circulating) * PRICE : null,
    fdv_usd: PRICE ? toQtov(totalSupply) * PRICE : null,
    tvl_qtov: toQtov(tvl),
    tvl_usd: PRICE ? toQtov(tvl) * PRICE : null,
    breakdown,
  };
}

async function loop() {
  try {
    await recompute();
  } catch (e) {
    snapshot = { ...snapshot, error: String(e) };
  }
  setTimeout(loop, cfg.poll_ms);
}

loop();

http
  .createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.setHeader("access-control-allow-origin", "*");
    const path = req.url.split("?")[0];
    if (path === "/metrics" || path === "/") {
      res.end(JSON.stringify(snapshot, null, 2));
      return;
    }
    const key = path.slice(1);
    if (Object.prototype.hasOwnProperty.call(snapshot, key)) {
      res.end(JSON.stringify({ [key]: snapshot[key] }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "unknown", available: Object.keys(snapshot) }));
  })
  .listen(PORT, BIND, () => {
    process.stdout.write(`oracle on ${BIND}:${PORT} to ${RPC}\n`);
  });
