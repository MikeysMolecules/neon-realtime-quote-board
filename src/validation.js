export const MAX_BODY_BYTES = 8192;
export const MAX_QUOTES_PER_BOARD = 40;
export const DEFAULT_BOARD_KEY = "public-sandbox";
// Global storage caps (NQB-03). These bound total rows even when callers rotate board keys.
export const MAX_QUOTES_GLOBAL = 400;
export const MAX_BOARDS_GLOBAL = 20;
// Daily write budgets (NQB-03), counted per UTC day in the database.
export const MAX_WRITES_PER_IP_PER_DAY = 40;
export const MAX_WRITES_GLOBAL_PER_DAY = 200;

const BOARD_KEY_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const TOKEN_RE = /^[a-f0-9]{32,64}$/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function cleanText(value, { multiline = false } = {}) {
  if (typeof value !== "string") return "";
  let s = value.replace(CONTROL_CHARS_RE, "");
  if (!multiline) {
    s = s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ");
  } else {
    s = s.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }
  return s.trim();
}

export function validateBoardKey(raw) {
  if (raw === undefined || raw === null || raw === "") return DEFAULT_BOARD_KEY;
  if (typeof raw !== "string") {
    throw new AppError(400, "INVALID_BOARD_KEY", "Board key must be a string.");
  }
  const key = raw.trim().toLowerCase();
  if (!BOARD_KEY_RE.test(key)) {
    throw new AppError(
      400,
      "INVALID_BOARD_KEY",
      "Board key must be 3-40 lowercase letters, numbers, or hyphens."
    );
  }
  return key;
}

export function validatePublicToken(raw) {
  if (typeof raw !== "string" || !TOKEN_RE.test(raw)) {
    throw new AppError(400, "INVALID_TOKEN", "Invalid quote link token.");
  }
  return raw;
}

function assertPlainObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "INVALID_JSON", "Request body must be a JSON object.");
  }
}

export function validateCreateQuote(body, boardKey = DEFAULT_BOARD_KEY) {
  assertPlainObject(body);
  const title = cleanText(body.title);
  const clientLabel = cleanText(body.clientLabel);
  const scopeSummary = cleanText(body.scopeSummary, { multiline: true });
  const amountLabel = cleanText(body.amountLabel);

  if (title.length < 3 || title.length > 140) {
    throw new AppError(400, "INVALID_TITLE", "Quote title must be between 3 and 140 characters.");
  }
  if (clientLabel.length < 2 || clientLabel.length > 100) {
    throw new AppError(400, "INVALID_CLIENT_LABEL", "Client name must be between 2 and 100 characters.");
  }
  if (scopeSummary.length < 5 || scopeSummary.length > 1500) {
    throw new AppError(400, "INVALID_SCOPE", "Scope summary must be between 5 and 1500 characters.");
  }
  if (amountLabel.length < 1 || amountLabel.length > 40) {
    throw new AppError(400, "INVALID_AMOUNT", "Amount label must be between 1 and 40 characters.");
  }

  // Public sandbox always tags quotes as Sample Quote (Example Data)
  const isSample = boardKey === DEFAULT_BOARD_KEY ? true : body.isSample !== false;

  return { title, clientLabel, scopeSummary, amountLabel, isSample };
}

export function validateDecision(body) {
  assertPlainObject(body);
  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (action !== "approve" && action !== "request_change") {
    throw new AppError(400, "INVALID_ACTION", "Action must be approve or request_change.");
  }

  const actorName = cleanText(body.actorName) || "Client Reviewer";
  if (actorName.length > 100) {
    throw new AppError(400, "INVALID_ACTOR", "Reviewer name must be 100 characters or fewer.");
  }

  const note = cleanText(body.note, { multiline: true });
  if (note.length > 800) {
    throw new AppError(400, "INVALID_NOTE", "Note must be 800 characters or fewer.");
  }
  if (action === "request_change" && note.length < 3) {
    throw new AppError(
      400,
      "NOTE_REQUIRED",
      "Please include a short note (at least 3 characters) when requesting changes."
    );
  }

  let expectedVersion = null;
  if (body.expectedVersion !== undefined && body.expectedVersion !== null) {
    if (
      typeof body.expectedVersion !== "number" ||
      !Number.isInteger(body.expectedVersion) ||
      body.expectedVersion < 1 ||
      body.expectedVersion > 1000000
    ) {
      throw new AppError(400, "INVALID_VERSION", "expectedVersion must be a positive integer.");
    }
    expectedVersion = body.expectedVersion;
  }

  return { action, actorName, note, expectedVersion };
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function generatePublicToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const SAMPLE_QUOTES = [
  {
    title: "Website Speed & Mobile Layout Cleanup",
    clientLabel: "Harborline Roasters (Sample)",
    scopeSummary:
      "Fix mobile navigation overflow, compress hero images, and wire contact form alerts for the wholesale ordering page. Example data for sandbox testing.",
    amountLabel: "$1,250 (Example)",
    isSample: true,
  },
  {
    title: "Inventory Sync Webhook & Low-Stock Alerts",
    clientLabel: "Cedar & Pine Hardware (Sample)",
    scopeSummary:
      "Connect nightly warehouse CSV export to the storefront inventory table and send daily low-stock summaries to the store manager. Example data for sandbox testing.",
    amountLabel: "$2,400 (Example)",
    isSample: true,
  },
  {
    title: "Service Booking Calendar & Reminder SMS Copy",
    clientLabel: "Northwind Bicycle Co. (Sample)",
    scopeSummary:
      "Set up tune-up appointment slots, confirmation emails, and 24-hour reminder templates for the spring repair queue. Example data for sandbox testing.",
    amountLabel: "$890 (Example)",
    isSample: true,
  },
];
