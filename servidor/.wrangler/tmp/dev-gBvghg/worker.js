var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var ORIGENS = ["https://disparesportes.github.io", "http://localhost:8765"];
var MAX_VIDEO = 95 * 1024 * 1024;
var ID = "[A-Za-z0-9_-]{3,40}";
async function sha(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("agachamento:" + t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
__name(sha, "sha");
function igual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
__name(igual, "igual");
var worker_default = {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ORIGENS.includes(origin) ? origin : ORIGENS[0],
      "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Alterado,X-Nome",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin"
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = /* @__PURE__ */ __name((o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } }), "json");
    try {
      const path = new URL(req.url).pathname;
      const senha = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (senha.length < 8) return json({ erro: "senha precisa ter ao menos 8 caracteres" }, 401);
      const h = await sha(senha);
      const cfg = await env.B.get("config/senha");
      const salvo = cfg ? await cfg.text() : null;
      if (path === "/iniciar" && req.method === "POST") {
        if (!salvo) {
          await env.B.put("config/senha", h);
          return json({ ok: true, nova: true });
        }
        return igual(salvo, h) ? json({ ok: true }) : json({ erro: "senha errada" }, 401);
      }
      if (!salvo || !igual(salvo, h)) return json({ erro: "senha errada" }, 401);
      if (path === "/lista" && req.method === "GET") {
        const analises = [], videos = [];
        for (const [prefix, fn] of [["a/", (o) => analises.push({ id: o.key.slice(2, -5), alterado: Number(o.customMetadata?.alterado || 0), nome: o.customMetadata?.nome || "" })], ["v/", (o) => videos.push(o.key.slice(2))]]) {
          let cursor;
          do {
            const r = await env.B.list({ prefix, cursor, include: ["customMetadata"] });
            r.objects.forEach(fn);
            cursor = r.truncated ? r.cursor : void 0;
          } while (cursor);
        }
        return json({ analises, videos });
      }
      let m = path.match(new RegExp(`^/a/(${ID})$`));
      if (m) {
        const k = `a/${m[1]}.json`;
        if (req.method === "GET") {
          const o = await env.B.get(k);
          return o ? new Response(o.body, { headers: { ...cors, "Content-Type": "application/json" } }) : json({ erro: "n\xE3o encontrado" }, 404);
        }
        if (req.method === "PUT") {
          const alt = Number(req.headers.get("X-Alterado") || 0);
          const old = await env.B.head(k);
          const altOld = Number(old?.customMetadata?.alterado || 0);
          if (old && altOld >= alt) return json({ erro: "a nuvem tem uma vers\xE3o mais nova", alterado: altOld }, 409);
          const body = await req.text();
          JSON.parse(body);
          await env.B.put(k, body, { httpMetadata: { contentType: "application/json" }, customMetadata: { alterado: String(alt), nome: decodeURIComponent(req.headers.get("X-Nome") || "").slice(0, 80) } });
          return json({ ok: true });
        }
      }
      m = path.match(new RegExp(`^/v/(${ID})/(lateral|frontal)$`));
      if (m) {
        const k = `v/${m[1]}/${m[2]}`;
        if (req.method === "GET") {
          const o = await env.B.get(k);
          return o ? new Response(o.body, { headers: { ...cors, "Content-Type": o.httpMetadata?.contentType || "video/mp4" } }) : json({ erro: "n\xE3o encontrado" }, 404);
        }
        if (req.method === "PUT") {
          const len = Number(req.headers.get("Content-Length") || 0);
          if (len > MAX_VIDEO) return json({ erro: "v\xEDdeo maior que 95 MB" }, 413);
          await env.B.put(k, req.body, { httpMetadata: { contentType: req.headers.get("Content-Type") || "video/mp4" } });
          return json({ ok: true });
        }
      }
      return json({ erro: "rota n\xE3o encontrada" }, 404);
    } catch (e) {
      return json({ erro: String(e?.message || e) }, 500);
    }
  }
};

// ../../../../tmp/claude-0/s/538889050181/scratchpad/wr/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../tmp/claude-0/s/538889050181/scratchpad/wr/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-sBeXRM/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../tmp/claude-0/s/538889050181/scratchpad/wr/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-sBeXRM/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
