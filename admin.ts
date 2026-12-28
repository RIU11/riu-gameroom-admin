// Supabase の Edge Function「admin」：管理ページの一覧・1件・回答の送信
// 作るときに「Verify JWT」（JWT の確認）はオフにする。代わりに、管理ページの合い鍵をここで確かめる
// 秘密の値（RESEND_API_KEY・ADMIN_EMAIL）は Supabase の Secrets に入れる。ファイルには書かない
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const when = (t: string) => new Date(t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function digest(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST だけ受けます" }, 405);
  const input = await req.json().catch(() => ({}));
  const key = String(input.key ?? "");
  if (key.length < 32) return reply({ error: "合い鍵がありません" }, 400);

  const { data: saved } = await db.from("admin_key").select("hash").eq("id", 1).maybeSingle();
  if (input.action === "claim") {
    // 最初の1回だけ：この合い鍵を管理用にする
    if (saved) return reply({ error: "もう別の合い鍵で使われています。その端末の「ほかの端末で開くリンク」を使ってください" }, 409);
    const { error } = await db.from("admin_key").insert({ id: 1, hash: await digest(key) });
    return error ? reply({ error: error.message }, 500) : reply({ ok: true });
  }
  if (!saved) return reply({ error: "まだ管理用の端末がありません", fresh: true }, 428);
  if (!same(await digest(key), saved.hash)) return reply({ error: "合い鍵がちがいます" }, 403);

  if (input.action === "list") {
    const { data, error } = await db.from("messages").select("id, created_at, kind, game, category, subject, body, shots, answered_at").order("created_at", { ascending: false }).limit(500);
    return error ? reply({ error: error.message }, 500) : reply({ items: data });
  }
  if (input.action === "get") {
    const { data: m, error } = await db.from("messages").select("*").eq("id", input.id).single();
    if (error || !m) return reply({ error: "見つかりません" }, 404);
    let pics: string[] = [];
    if (m.shots?.length) { const r = await db.storage.from("shots").createSignedUrls(m.shots, 3600); pics = (r.data ?? []).map((x) => x.signedUrl ?? ""); }
    return reply({ item: m, pics });
  }
  if (input.action === "check") {
    return reply({ ok: true, mail: !!(Deno.env.get("RESEND_API_KEY") && Deno.env.get("ADMIN_EMAIL")) });
  }
  if (input.action !== "answer" && input.action !== "test") return reply({ error: "知らない頼みです" }, 400);

  const resend = Deno.env.get("RESEND_API_KEY"), to = Deno.env.get("ADMIN_EMAIL");
  if (!resend || !to) return reply({ error: "Supabase の Secrets に RESEND_API_KEY と ADMIN_EMAIL がありません" }, 500);
  let subject: string, text: string, replyTo: string | undefined, answer = "";
  if (input.action === "test") {
    subject = "【RIUのゲーム制作部屋】メールのテスト";
    text = "管理ページからのテストです。このメールが届いたら、回答の送信は使えます。";
  } else {
    answer = String(input.answer ?? "").trim();
    if (!answer) return reply({ error: "回答が空です" }, 400);
    if (answer.length > 8000) return reply({ error: "回答が長すぎます" }, 400);
    const { data: m, error } = await db.from("messages").select("*").eq("id", input.id).single();
    if (error || !m) return reply({ error: "見つかりません" }, 404);
    const what = m.kind === "contact" ? "直接連絡" : "フィードバック";
    subject = `【回答】${m.subject || m.body.split("\n")[0].slice(0, 40)}`;
    text = `${answer}\n\n──── もとの${what}（${when(m.created_at)}）────\n` + (m.subject ? `用件：${m.subject}\n\n` : "") +
      `${m.body}\n\n返信用のメール：${m.reply_email || "なし"}\n` + (m.reply_email ? "（このメールに「返信」すると、送り先がこの人になります）\n" : "");
    replyTo = m.reply_email || undefined;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "RIUのゲーム制作部屋 <onboarding@resend.dev>", to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) return reply({ error: "メールを送れませんでした（" + r.status + "）：" + (await r.text()).slice(0, 300) }, 502);
  if (input.action === "answer") {
    const { error } = await db.from("messages").update({ answer, answered_at: new Date().toISOString() }).eq("id", input.id);
    if (error) return reply({ error: "メールは送れましたが、記録できませんでした：" + error.message }, 500);
  }
  return reply({ ok: true });
});
