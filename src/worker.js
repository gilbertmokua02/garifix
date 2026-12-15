// Cloudflare entry point: /api/* goes to the GariFix Hub (a Durable Object); everything else is the app.
import { DurableObject } from "cloudflare:workers";
import { HubCore } from "./hub.js";

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sockets = {
      list: () => ctx.getWebSockets(),
      attachment: ws => ws.deserializeAttachment(),
      accept: (uid, payload) => {
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        ctx.acceptWebSocket(server);
        server.serializeAttachment({ uid });
        server.send(JSON.stringify({ t: "sync", sync: payload() }));
        return new Response(null, { status: 101, webSocket: client });
      },
    };
    ctx.blockConcurrencyWhile(async () => { this.core = new HubCore(ctx.storage.sql, env, sockets, undefined, p => ctx.waitUntil(p)); });
  }
  async fetch(request) { if (!this.alarmOk) { this.alarmOk = true; try { if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 60e3); } catch (e) {} } return this.core.handle(request); }
  async alarm() { try { this.core.freeWarn(); } catch (e) {} await this.ctx.storage.setAlarm(Date.now() + 6 * 3600e3); }
  async webSocketMessage(ws, message) {
    if (message === "ping") { ws.send("pong"); return; }
    if (message === "sync") { const a = ws.deserializeAttachment(); if (a && a.uid) ws.send(JSON.stringify({ t: "sync", sync: this.core.payload(a.uid) })); }
  }
  async webSocketClose(ws, code, reason, wasClean) { try { ws.close(code, reason); } catch (e) { try { ws.close(); } catch (_) {} } }
  async webSocketError(ws) { try { ws.close(); } catch (_) {} }
}

const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=(self), camera=(self), microphone=()",
  "x-frame-options": "DENY",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const gm = url.pathname.match(/^\/go(?:\/([A-Za-z0-9-]{1,24}))?\/?$/);
    if (gm) {
      const u = new URL("/api/go", url); u.searchParams.set("from", gm[1] || url.searchParams.get("from") || "link"); if (url.searchParams.get("to")) u.searchParams.set("to", url.searchParams.get("to"));
      return env.HUB.get(env.HUB.idFromName("main")).fetch(new Request(u, request));
    }
    if (url.pathname.startsWith("/api/")) {
      const stub = env.HUB.get(env.HUB.idFromName("main"));
      return stub.fetch(request);
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
    return out;
  },
};
