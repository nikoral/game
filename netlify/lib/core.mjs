// Общая логика: Telegram Bot API, проверка initData, хранилище (Netlify Blobs).
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

export const PRICE = +(process.env.PRICE_STARS || 150);
export const MONTH = 2592000; // для подписок Telegram допускает только 30 дней
export const now = () => Math.floor(Date.now() / 1e3);
const store = name => getStore({ name, consistency: "strong" });
export const usersDB = () => store("users"), paymentsDB = () => store("payments"), resultsDB = () => store("results");

export async function bot(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}

// Проверка подписи initData: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export function auth(header) {
  const p = new URLSearchParams((header || "").replace(/^tma /, ""));
  const hash = p.get("hash"); p.delete("hash");
  if (!hash) return null;
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(process.env.BOT_TOKEN).digest();
  const calc = crypto.createHmac("sha256", key).update(check).digest("hex");
  if (hash.length !== calc.length || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(calc))) return null;
  if (now() - +p.get("auth_date") > 86400) return null; // данные старше суток не принимаем
  let u; try { u = JSON.parse(p.get("user")); } catch { return null; }
  if (!u?.id) return null;
  return { id: u.id, name: (u.first_name || "Игрок").slice(0, 20) };
}

export async function proUntil(id) { return (await usersDB().get(String(id), { type: "json" }))?.pro_until || 0; }
export async function grant(id, until) { await usersDB().setJSON(String(id), { pro_until: Math.max(await proUntil(id), until) }); }
export const revoke = id => usersDB().setJSON(String(id), { pro_until: now() });
