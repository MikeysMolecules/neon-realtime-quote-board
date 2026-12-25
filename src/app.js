import {
  AppError,
  MAX_BODY_BYTES,
  validateBoardKey,
  validateCreateQuote,
  validateDecision,
  validatePublicToken,
} from "./validation.js";
import { renderOpsPage, renderClientPage, renderNotFoundPage } from "./html.js";

const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; connect-src 'self' https://*.neon.tech wss://*.neon.tech; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'",
};


const PUBLIC_SANDBOX = "public-sandbox";

async function sha256Bytes(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

async function timingSafeEqualText(a, b) {
  const [left, right] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function configuredOperatorToken(operatorToken) {
  if (typeof operatorToken !== "string") return "";
  return operatorToken.trim();
}

function presentedOperatorToken(request) {
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.match(/^Bearer\s+(\S+)\s*$/i);
  if (bearer) return bearer[1];
  const alt = request.headers.get("x-operator-token");
  if (typeof alt === "string" && alt.trim()) return alt.trim();
  return "";
}

async function operatorState(request, operatorToken) {
  const configured = configuredOperatorToken(operatorToken);
  const presented = presentedOperatorToken(request);
  if (!configured) {
    return { authenticated: false, configured: false, presented: Boolean(presented) };
  }
  if (!presented) {
    return { authenticated: false, configured: true, presented: false };
  }
  const matched = await timingSafeEqualText(presented, configured);
  return { authenticated: matched, configured: true, presented: true };
}

function denyOperator(state) {
  if (!state.configured) {
    throw new AppError(503, "OPERATOR_AUTH_UNCONFIGURED", "Operator authentication is not configured.");
  }
  throw new AppError(401, "OPERATOR_AUTH_REQUIRED", "Operator authentication is required.");
}

function publicSandboxView(board) {
  const quotes = (board.quotes || [])
    .filter((q) => q.is_sample === true)
    .map((q) => {
      // NQB-01: the approval token is a bearer secret; never list it to anonymous viewers.
      const { public_token, ...safe } = q;
      return safe;
    });
  const ids = new Set(quotes.map((q) => q.id));
  const auditEvents = (board.auditEvents || []).filter((e) => ids.has(e.quote_id));
  return { quotes, auditEvents };
}

async function clientIpKey(request) {
  const raw =
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown";
  const digest = await sha256Bytes(raw.slice(0, 128));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function enforceWriteBudget(store, request) {
  if (!store || typeof store.consumeWriteBudget !== "function") {
    throw new AppError(503, "RATE_LIMIT_UNAVAILABLE", "Write limits are unavailable.");
  }
  await store.consumeWriteBudget(await clientIpKey(request));
}

function withHeaders(status, contentType, body, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
      ...extra,
    },
  });
}

function jsonResponse(status, payload) {
  return withHeaders(status, "application/json; charset=utf-8", JSON.stringify(payload));
}

async function readJsonBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json.");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw new AppError(413, "PAYLOAD_TOO_LARGE", `Request body exceeds ${MAX_BODY_BYTES} bytes.`);
  }

  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) {
    throw new AppError(413, "PAYLOAD_TOO_LARGE", `Request body exceeds ${MAX_BODY_BYTES} bytes.`);
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "INVALID_JSON", "Malformed JSON body.");
  }
}

export function createApp({ store, realtimeSealer = null, clientBundle = "", operatorToken = "" }) {
  return async function handleRequest(request) {
    try {
      const url = new URL(request.url);
      const { pathname } = url;
      const method = request.method.toUpperCase();

      if (method === "GET" && pathname === "/assets/client.js") {
        return withHeaders(200, "application/javascript; charset=utf-8", clientBundle, {
          "Cache-Control": "public, max-age=300",
        });
      }

      if (method === "GET" && pathname === "/api/health") {
        const dbHealth = await store.health();
        return jsonResponse(200, {
          ok: true,
          postgres: dbHealth.pgVersion,
          realtime: Boolean(realtimeSealer),
        });
      }

      if (method === "GET" && pathname === "/") {
        const boardKey = validateBoardKey(url.searchParams.get("board"));
        const state = await operatorState(request, operatorToken);
        const board = await store.listBoard(boardKey);
        if (state.authenticated) {
          return withHeaders(200, "text/html; charset=utf-8", renderOpsPage({ boardKey, ...board }));
        }
        if (boardKey !== PUBLIC_SANDBOX) {
          denyOperator(state);
        }
        if (state.presented && !state.authenticated) {
          denyOperator(state);
        }
        const visible = publicSandboxView(board);
        return withHeaders(200, "text/html; charset=utf-8", renderOpsPage({ boardKey, ...visible }));
      }

      const clientPageMatch = pathname.match(/^\/q\/([^/]+)$/);
      if (method === "GET" && clientPageMatch) {
        const rawToken = decodeURIComponent(clientPageMatch[1]);
        let token;
        try {
          token = validatePublicToken(rawToken);
        } catch {
          return withHeaders(404, "text/html; charset=utf-8", renderNotFoundPage());
        }
        const record = await store.getQuoteByToken(token);
        if (!record) {
          return withHeaders(404, "text/html; charset=utf-8", renderNotFoundPage());
        }
        return withHeaders(200, "text/html; charset=utf-8", renderClientPage(record));
      }

      if (method === "GET" && pathname === "/api/quotes") {
        const boardKey = validateBoardKey(url.searchParams.get("board"));
        const state = await operatorState(request, operatorToken);
        const board = await store.listBoard(boardKey);
        if (state.authenticated) {
          return jsonResponse(200, { boardKey, ...board });
        }
        if (boardKey !== PUBLIC_SANDBOX) {
          denyOperator(state);
        }
        if (state.presented && !state.authenticated) {
          denyOperator(state);
        }
        return jsonResponse(200, { boardKey, ...publicSandboxView(board) });
      }

      if (method === "POST" && pathname === "/api/sandbox/seed") {
        const boardKey = validateBoardKey(url.searchParams.get("board"));
        if (boardKey !== PUBLIC_SANDBOX) {
          throw new AppError(403, "SANDBOX_ONLY", "Sandbox seeding is limited to public-sandbox.");
        }
        const state = await operatorState(request, operatorToken);
        if (state.presented && !state.authenticated) {
          denyOperator(state);
        }
        await enforceWriteBudget(store, request);
        const result = await store.seedSandbox(PUBLIC_SANDBOX);
        const visible = state.authenticated ? result : { ...result, ...publicSandboxView(result) };
        return jsonResponse(200, { boardKey: PUBLIC_SANDBOX, seededCount: result.seededCount, quotes: visible.quotes, auditEvents: visible.auditEvents });
      }

      if (method === "POST" && pathname === "/api/quotes") {
        const boardKey = validateBoardKey(url.searchParams.get("board"));
        const state = await operatorState(request, operatorToken);
        if (boardKey !== PUBLIC_SANDBOX && !state.authenticated) {
          denyOperator(state);
        }
        if (boardKey === PUBLIC_SANDBOX && state.presented && !state.authenticated) {
          denyOperator(state);
        }
        const body = await readJsonBody(request);
        const input = validateCreateQuote(body, boardKey);
        if (!state.authenticated) {
          input.isSample = true;
        }
        await enforceWriteBudget(store, request);
        const created = await store.createQuote(boardKey, input);
        return jsonResponse(201, created);
      }

      if (method === "GET" && pathname === "/api/realtime/ops") {
        const boardKey = validateBoardKey(url.searchParams.get("board"));
        const state = await operatorState(request, operatorToken);
        if (!state.authenticated && boardKey !== PUBLIC_SANDBOX) {
          denyOperator(state);
        }
        if (!state.authenticated && state.presented) {
          denyOperator(state);
        }
        if (!realtimeSealer) {
          return jsonResponse(503, { error: "REALTIME_UNAVAILABLE", message: "Realtime not configured." });
        }
        if (state.authenticated) {
          const sealed = await realtimeSealer.sealOps(boardKey);
          return jsonResponse(200, { boardKey, ...sealed });
        }
        if (typeof realtimeSealer.sealOpsSandbox !== "function") {
          return jsonResponse(503, { error: "REALTIME_UNAVAILABLE", message: "Realtime not configured." });
        }
        const sealed = await realtimeSealer.sealOpsSandbox(PUBLIC_SANDBOX);
        return jsonResponse(200, { boardKey: PUBLIC_SANDBOX, ...sealed });
      }

      const rtQuoteMatch = pathname.match(/^\/api\/realtime\/quote\/([^/]+)$/);
      if (method === "GET" && rtQuoteMatch) {
        const token = validatePublicToken(decodeURIComponent(rtQuoteMatch[1]));
        const record = await store.getQuoteByToken(token);
        if (!record) {
          throw new AppError(404, "QUOTE_NOT_FOUND", "Quote not found.");
        }
        if (!realtimeSealer) {
          return jsonResponse(503, { error: "REALTIME_UNAVAILABLE", message: "Realtime not configured." });
        }
        const sealed = await realtimeSealer.sealClientQuote(token, record.quote.id);
        return jsonResponse(200, sealed);
      }

      const apiQuoteMatch = pathname.match(/^\/api\/quotes\/([^/]+)$/);
      if (method === "GET" && apiQuoteMatch) {
        const token = validatePublicToken(decodeURIComponent(apiQuoteMatch[1]));
        const record = await store.getQuoteByToken(token);
        if (!record) {
          throw new AppError(404, "QUOTE_NOT_FOUND", "Quote not found.");
        }
        return jsonResponse(200, record);
      }

      const decisionMatch = pathname.match(/^\/api\/quotes\/([^/]+)\/decision$/);
      if (method === "POST" && decisionMatch) {
        const token = validatePublicToken(decodeURIComponent(decisionMatch[1]));
        const body = await readJsonBody(request);
        const input = validateDecision(body);
        await enforceWriteBudget(store, request);
        const result = await store.applyDecision(token, input);
        if (result.kind === "not_found") {
          throw new AppError(404, "QUOTE_NOT_FOUND", "Quote not found.");
        }
        if (result.kind === "conflict") {
          return jsonResponse(409, {
            error: "QUOTE_ALREADY_DECIDED",
            message: `This quote is already marked ${result.currentStatus}.`,
            currentStatus: result.currentStatus,
            currentVersion: result.currentVersion,
          });
        }
        return jsonResponse(200, { quote: result.quote, auditEvent: result.auditEvent });
      }

      if (pathname.startsWith("/api/")) {
        return jsonResponse(404, { error: "NOT_FOUND", message: "API route not found." });
      }
      return withHeaders(404, "text/html; charset=utf-8", renderNotFoundPage());
    } catch (err) {
      if (err instanceof AppError) {
        return jsonResponse(err.status, {
          error: err.code,
          message: err.message,
          ...err.extra,
        });
      }
      return jsonResponse(500, { error: "INTERNAL_ERROR", message: "Unexpected server error." });
    }
  };
}
