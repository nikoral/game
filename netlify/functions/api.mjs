// Запросы из Mini App: /api/me, /api/invoice, /api/result (тот же домен, CORS не нужен)
import crypto from "node:crypto";
import { PRICE, MONTH, now, bot, auth, proUntil, resultsDB } from "../lib/core.mjs";

export const config = { path: "/api/*" };
const J = (o, c = 200) => new Response(JSON.stringify(o), { status: c, headers: { "Content-Type": "application/json" } });

export default async req => {
  const p = new URL(req.url).pathname, user = auth(req.headers.get("authorization"));
  if (!user) return J({ error: "bad initData" }, 401);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  if (p === "/api/me") { const u = await proUntil(user.id); return J({ pro: u > now(), until: u, price: PRICE }); }

  if (p === "/api/invoice" && body.product === "pro_month") {
    const link = await bot("createInvoiceLink", {
      title: "Карта чемпионов Pro", description: "Безлимитные тренировки и подсказки. 30 дней, автопродление.",
      payload: `pro_month:${user.id}:${crypto.randomBytes(4).toString("hex")}`, // ≤128 байт
      currency: "XTR", prices: [{ label: "Pro, 30 дней", amount: PRICE }], subscription_period: MONTH, // provider_token для Stars не нужен
    });
    return J({ link });
  }

  if (p === "/api/result") { // итог игры дня → рейтинг (один результат на игрока в день)
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(body.day) && Math.abs(Date.parse(body.day) - Date.now()) < 2 * 864e5 &&
      Array.isArray(body.res) && body.res.length === 5 && body.res.every(n => Number.isInteger(n) && n >= 0 && n <= 1000);
    if (!ok) return J({ error: "bad result" }, 400);
    const R = resultsDB(), mineKey = `${body.day}:${user.id}`, dayKey = `day:${body.day}`;
    let mine = await R.get(mineKey, { type: "json" });
    let agg = (await R.get(dayKey, { type: "json" })) || { total: 0, h: Array(101).fill(0), top: [] };
    if (!mine) {
      mine = { score: body.res.reduce((a, b) => a + b, 0) };
      await R.setJSON(mineKey, mine);
      agg.total++; agg.h[Math.floor(mine.score / 50)]++;
      agg.top = [...agg.top, { n: user.name, s: mine.score }].sort((a, b) => b.s - a.s).slice(0, 5);
      await R.setJSON(dayKey, agg); // при одновременной записи счётчик может чуть разойтись — для рейтинга допустимо
    }
    const b = Math.floor(mine.score / 50), below = agg.h.slice(0, b).reduce((a, c) => a + c, 0) + Math.max(0, (agg.h[b] - 1) / 2);
    return J({ total: agg.total, better: Math.round(100 * below / agg.total), mine: mine.score, top: agg.top });
  }
  return J({ error: "not found" }, 404);
};
