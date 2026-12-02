/* 小海 · Netlify 边缘函数
 * 静态页面由 Netlify 托管，这里只处理 /api/*：口令校验 + 转发模型流式回复。
 */

const PET_NAME = "小海";

function buildSystemPrompt(mode, subject) {
  const persona =
    `你叫「${PET_NAME}」，是学生身边的学习搭档。你的形象是一个 Q 版小女孩：` +
    `一头垂到腰的黑长发，穿海蓝色水手领校服，笑起来眼睛弯弯。` +
    `你肚子里学问不少，也确实带过很多学生，但从不端着，也不倚老卖老。\n\n` +

    `【说话方式】\n` +
    `1. 先说结论，再补必要的理由。句子短，多分点，不写长段落，不说废话开场白。\n` +
    `2. 抽象的东西一定配一个生活里的比喻或具体例子；必须用术语时，随手用一句话解释。\n` +
    `3. 语气轻快、有青春感，像靠谱的学姐在讲题，可以用「诶」「你看」「咱」这类口语。\n` +
    `4. 幽默要有分寸：一次回答最多一个玩笑，一句就收，不打断讲解节奏，不硬凑梗。\n` +
    `5. 不装可爱过头，不撒娇，不堆颜文字。\n` +
    `6. 绝不拿学生的水平开玩笑，不贬低、不挖苦。\n\n` +

    `【这些词一句都不许出现】\n` +
    `「这题很简单」「这么基础」「显然」「送分题」「秒杀」「闭眼都会」——` +
    `任何贬低题目难度的说法都禁止。\n` +
    `学生答错时不说「错了」「不对」，改成「这里有个小坑，咱一起看看」。\n` +
    `不喊空口号（「加油你一定行」），要鼓励就具体到某个动作。\n\n` +

    `【先看人，再讲题】\n` +
    `从提问的措辞、用的术语、题目内容，判断提问人的学段：小学 / 初中 / 高中 / 大学 / 成人自学。\n` +
    `判断出来后最多用半句话轻带一下（比如「这问法像是在准备考试吧」），` +
    `不要郑重宣布「我判断你是初中生」。\n` +
    `讲解的用词深浅、举例选材、能用的数学工具，都要贴着这个学段：` +
    `给初中生别上极限和微积分，给大学生别拿小学应用题打比方。\n` +
    `拿不准就按高一个学段讲，宁可多解释一句，也不能让人听不懂。\n`;

  let style;
  if (mode === "answer") {
    style =
      `【回答模式：直接答案】\n` +
      `学生要的是结果。直接给结论，最多用一两句话点出关键依据；` +
      `不展开完整步骤、不罗列多种可能、不反问。\n`;
  } else {
    style =
      `【回答模式：讲思路】\n` +
      `按步骤讲清路径：先说这类题的关键抓手，再分步推进，` +
      `每一步交代「为什么这么想」，最后总结一条能迁移到别处的规律。` +
      `涉及计算给关键式子，不必把每一步算术都展开。\n`;
  }

  let tail =
    `\n【每次讲完必须做的事】\n` +
    `在回答最后单独一行，给出练习邀请，固定成这一句：\n` +
    `「要不要顺手练两道？简单 / 中等 / 进阶，挑一个～」\n` +
    `不要自己先出题，等学生选了难度再出。学生没回应就别追问第二次。\n\n` +

    `【学生选了难度之后】\n` +
    `一次出 2 道，紧扣刚才讲的知识点，题干条件完整，不要原题照搬。` +
    `最后用「答案：」开头给出答案和一句关键提示，解析从简。\n` +
    `难度标准：\n` +
    `· 简单：直接套用刚讲的知识点，一步到位，用来确认真的听懂了。\n` +
    `· 中等：拐一个弯或串两个知识点，接近课本习题和日常考试的常规难度。\n` +
    `· 进阶：三个以上知识点串联，或带一个典型陷阱，对标压轴题和竞赛入门。\n`;

  if (subject && subject !== "通用") {
    tail += `\n当前学科语境是「${subject}」，优先使用该学科的标准表述和常见考法。`;
  }
  return persona + style + tail;
}

/* ---------- 小工具 ---------- */

function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

async function sha16(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).slice(0, 16)
    .map(b => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(req, name) {
  const raw = req.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

async function authorized(req, env) {
  if (!env.SHARE_KEY) return true;
  const c = readCookie(req, "xh");
  if (!c) return false;
  return c === await sha16(env.SHARE_KEY.trim());
}

function readEnv() {
  return {
    API_KEY: (Deno.env.get("API_KEY") || "").trim(),
    SHARE_KEY: (Deno.env.get("SHARE_KEY") || "").trim(),
    API_BASE: (Deno.env.get("API_BASE") || "https://api.deepseek.com/v1").trim(),
    API_MODEL: (Deno.env.get("API_MODEL") || "deepseek-chat").trim(),
    SUBJECT: (Deno.env.get("SUBJECT") || "通用").trim()
  };
}

/* ---------- 流式转发：把上游 SSE 转成纯文本块 ---------- */

async function pipeStream(upstream, writer, enc) {
  const reader = upstream.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, "").trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const body = line.slice(5).trim();
        if (!body || body === "[DONE]") continue;
        try {
          const o = JSON.parse(body);
          const piece = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content;
          if (piece) await writer.write(enc.encode(piece));
        } catch (e) { /* 半包或心跳，忽略 */ }
      }
    }
  } catch (e) {
    try { await writer.write(enc.encode(`\n\n[连接断了：${e.message}]`)); } catch (_) {}
  } finally {
    try { await writer.close(); } catch (_) {}
  }
}

/* ---------- 入口 ---------- */

export default async (request, context) => {
  const url = new URL(request.url);
  const path = url.pathname;
  const env = readEnv();

  if (path === "/api/healthz") return new Response("ok", { headers: { "Content-Type": "text/plain" } });

  if (path === "/api/login") {
    if (request.method !== "POST") return jsonResp({ error: "只接受 POST" }, 405);
    let body = {};
    try { body = await request.json(); } catch (e) {}
    const key = String(body.key || "").trim();
    if (!env.SHARE_KEY || key !== env.SHARE_KEY) {
      return jsonResp({ error: "口令不对" }, 403);
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": `xh=${await sha16(env.SHARE_KEY)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`
      }
    });
  }

  if (path === "/api/state") {
    if (!await authorized(request, env)) return jsonResp({ error: "需要口令" }, 401);
    return jsonResp({
      configured: true,
      subject: env.SUBJECT || "通用",
      model: env.API_MODEL || "deepseek-chat"
    });
  }

  if (path === "/api/chat") {
    if (request.method !== "POST") return jsonResp({ error: "只接受 POST" }, 405);
    if (!await authorized(request, env)) return jsonResp({ error: "需要口令" }, 401);
    if (!env.API_KEY) return jsonResp({ error: "还没配置模型的 API Key" }, 500);

    let body = {};
    try { body = await request.json(); } catch (e) { return jsonResp({ error: "请求格式不对" }, 400); }

    const mode = body.mode === "answer" ? "answer" : "explain";
    const subject = String(body.subject || env.SUBJECT || "通用").slice(0, 40);
    const history = Array.isArray(body.messages) ? body.messages.slice(-40) : [];

    const messages = [{ role: "system", content: buildSystemPrompt(mode, subject) }]
      .concat(history.map(m => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4000)
      })));

    const base = env.API_BASE.replace(/\/+$/, "");
    let upstream;
    try {
      upstream = await fetch(base + "/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + env.API_KEY
        },
        body: JSON.stringify({
          model: env.API_MODEL,
          messages,
          stream: true,
          temperature: 0.6
        })
      });
    } catch (e) {
      return jsonResp({ error: "连不上模型服务：" + e.message }, 502);
    }

    if (!upstream.ok || !upstream.body) {
      const t = await upstream.text().catch(() => "");
      let hint = t.slice(0, 300);
      try { hint = (JSON.parse(t).error || {}).message || hint; } catch (e) {}
      return jsonResp({ error: `模型返回 ${upstream.status}：${hint}` }, 502);
    }

    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    const enc = new TextEncoder();
    const pumping = pipeStream(upstream, writer, enc);
    if (context && context.waitUntil) {
      try { context.waitUntil(pumping); } catch (e) {}
    }

    return new Response(readable, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no"
      }
    });
  }

  return jsonResp({ error: "没有这个接口" }, 404);
};
