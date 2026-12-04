const axios = require("axios");
const sequelize = require("../config/db");
const { QueryTypes } = require("sequelize");
const { randomUUID, createHmac, timingSafeEqual } = require("crypto");
const { Readable } = require("stream");
const fs = require("fs");

// =====================================================
// PABBLY CONFIGURATION
//
// Two modes are supported:
//
// 1. Pabbly Connect workflow (Webhook by Pabbly trigger):
//    PABBLY_API_URL=https://connect.pabbly.com/workflow/webhook/...
//
// 2. Pabbly Chatflow direct WhatsApp API:
//    PABBLY_API_URL=https://chatflow.pabbly.com/api/v1/messages
//    PABBLY_API_KEY=<Chatflow API token>
//
// Mode is auto-detected from the URL, or can be forced with
// PABBLY_MODE=webhook | chatflow.
// =====================================================

const SESSION_ID = "pabbly";
const SOURCE = "bhsquare-backend";
const DEFAULT_COUNTRY_CODE = process.env.WA_DEFAULT_COUNTRY_CODE || "91";

const PABBLY_TIMEOUT_MS = Number(process.env.PABBLY_TIMEOUT_MS) || 30000;
const DOCUMENT_MODE = String(
  process.env.PABBLY_DOCUMENT_MODE || "document",
).toLowerCase();
const DRIVE_FOLDER_NAME =
  process.env.PABBLY_DRIVE_FOLDER_NAME || "WhatsApp Shares";

function getEndpoint() {
  return (
    process.env.PABBLY_API_URL ||
    process.env.PABBLY_WEBHOOK_URL ||
    ""
  ).trim();
}

function getApiKey() {
  return (process.env.PABBLY_API_KEY || "").trim();
}

function isChatflowMode() {
  const forced = (process.env.PABBLY_MODE || "").trim().toLowerCase();
  if (forced === "chatflow") return true;
  if (forced === "webhook") return false;
  return /chatflow\.pabbly\.com/i.test(getEndpoint());
}

function isConfigured() {
  if (!getEndpoint()) return false;
  if (isChatflowMode() && !getApiKey()) return false;
  return true;
}

function configurationError() {
  const error = new Error(
    isChatflowMode()
      ? "Pabbly Chatflow is not configured. Set PABBLY_API_URL and PABBLY_API_KEY in .env"
      : "Pabbly is not configured. Set PABBLY_API_URL (or PABBLY_WEBHOOK_URL) in .env",
  );
  error.code = "PABBLY_NOT_CONFIGURED";
  return error;
}

function assertConfigured() {
  if (!isConfigured()) throw configurationError();
}

// =====================================================
// NUMBER HELPERS
// =====================================================

// Strips symbols/leading zeros and adds the country code to 10-digit numbers.
function normalizeNumber(number) {
  let n = String(number || "")
    .replace(/\D/g, "")
    .replace(/^0+/, "");
  if (n.length === 10) n = DEFAULT_COUNTRY_CODE + n;
  return n;
}

function validateNumber(number) {
  const n = normalizeNumber(number);
  if (n.length < 11 || n.length > 15) {
    throw new Error(`Invalid phone number: ${n || "(empty)"}`);
  }
  return n;
}

// =====================================================
// PABBLY REQUEST
// =====================================================

function buildHeaders() {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  const apiKey = getApiKey();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const extraHeaders = (process.env.PABBLY_HEADERS || "").trim();
  if (extraHeaders) {
    try {
      Object.assign(headers, JSON.parse(extraHeaders));
    } catch (error) {
      console.warn("Invalid PABBLY_HEADERS JSON:", error.message);
    }
  }

  return headers;
}

function safeResponseBody(data) {
  if (data === null || data === undefined) return null;

  if (typeof data === "string") {
    return data.length > 2000 ? `${data.slice(0, 2000)}...` : data;
  }

  try {
    const raw = JSON.stringify(data);
    if (raw.length <= 4000) return data;
    return { truncated: true, raw: `${raw.slice(0, 4000)}...` };
  } catch (_) {
    return String(data).slice(0, 2000);
  }
}

function pickPath(value, path) {
  return path.reduce((current, key) => {
    if (current === null || current === undefined) return undefined;
    return current[key];
  }, value);
}

function extractMessageId(data) {
  if (!data || typeof data !== "object") return null;

  const paths = [
    ["data", "metaResponse", "messages", 0, "id"],
    ["metaResponse", "messages", 0, "id"],
    ["messages", 0, "id"],
    ["wamid"],
    ["message_id"],
    ["messageId"],
    ["data", "message_id"],
    ["data", "messageId"],
    ["response", "message_id"],
    ["response", "messageId"],
    ["response", "id"],
    ["data", "id"],
    ["id"],
  ];

  for (const path of paths) {
    const value = pickPath(data, path);
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }

  return null;
}

function extractProviderStatus(data) {
  if (!data || typeof data !== "object") return null;

  const paths = [
    ["data", "metaResponse", "messages", 0, "message_status"],
    ["metaResponse", "messages", 0, "message_status"],
    ["message_status"],
    ["data", "message_status"],
    ["data", "status"],
    ["status"],
  ];

  for (const path of paths) {
    const value = pickPath(data, path);
    if (typeof value === "string" && value.trim()) return value.trim();
  }

  return null;
}

function wrapPabblyError(error) {
  const status = error.response?.status;
  const body = error.response?.data;
  const bodyText =
    typeof body === "string"
      ? body
      : body
        ? JSON.stringify(body)
        : error.message;

  const wrapped = new Error(
    status
      ? `Pabbly request failed (${status}): ${bodyText.slice(0, 500)}`
      : `Pabbly request failed: ${error.message}`,
  );

  wrapped.code =
    status === 429 ? "PABBLY_RATE_LIMITED" : "PABBLY_REQUEST_FAILED";
  wrapped.httpStatus = status || null;
  wrapped.responseBody = bodyText ? bodyText.slice(0, 1000) : null;
  return wrapped;
}

async function postToPabbly(payload) {
  assertConfigured();

  const endpoint = getEndpoint();

  try {
    const response = await axios.post(endpoint, payload, {
      headers: buildHeaders(),
      timeout: PABBLY_TIMEOUT_MS,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
    });

    const data = response.data;
    const responseData = safeResponseBody(data);
    // HTTP 200 can carry a rejection from Chatflow or from Meta inside it.
    const failure = [
      data?.data?.metaResponse?.messages?.[0],
      data?.metaResponse?.messages?.[0],
      data?.data?.metaResponse,
      data?.metaResponse,
      data?.data,
      data,
    ].find((body) => body && (
      body.success === false || body.error ||
      /^(error|failed|rejected)$/i.test(body.message_status || body.status)
    ));
    if (failure) {
      const reason = failure.error?.error_data?.details || failure.error?.message ||
        failure.error || failure.message || failure.message_status || failure.status || "unknown error";
      const advice = String(failure.error?.code) === "131047"
        ? " Ask the recipient to reply on WhatsApp, or use an approved template."
        : "";
      const error = new Error(
        `Pabbly rejected the message: ${String(reason).slice(0, 500)}${advice}`,
      );
      error.code = "PABBLY_REQUEST_FAILED";
      error.httpStatus = response.status >= 400 ? response.status : 502;
      error.responseBody = responseData;
      error.providerRejected = true;
      throw error;
    }

    return {
      httpStatus: response.status,
      data: responseData,
      messageId: extractMessageId(data),
      providerStatus: extractProviderStatus(data),
    };
  } catch (error) {
    if (error.code === "PABBLY_REQUEST_FAILED") throw error;
    throw wrapPabblyError(error);
  }
}

// Retry explicit rejections only, not ambiguous delivery failures such as 502.
function canRetryAsText(error) {
  return error?.code === "PABBLY_REQUEST_FAILED" &&
    (error.providerRejected || [400, 404, 422].includes(error.httpStatus));
}

// =====================================================
// GOOGLE DRIVE (for PDF/document links)
//
// Pabbly webhooks only accept JSON and have a 500 KB limit, so a
// PDF cannot be posted directly. The PDF is uploaded to Drive and
// a public download URL is sent to Pabbly.
// =====================================================

let driveClient = null;
let driveFolderId = null;

function getDriveClient() {
  if (driveClient) return driveClient;

  const { google } = require("googleapis");

  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    "https://developers.google.com/oauthplayground",
  );

  const refreshToken = (process.env.GOOGLE_REFRESH_TOKEN || "").trim();
  if (!refreshToken) {
    throw new Error(
      "GOOGLE_REFRESH_TOKEN is required to upload PDFs for Pabbly",
    );
  }

  client.setCredentials({ refresh_token: refreshToken });
  driveClient = google.drive({ version: "v3", auth: client });
  return driveClient;
}

function escapeDriveQuery(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

// Multer (and some browsers) report application/octet-stream for Blobs.
// Pabbly rejects that MIME type, so fall back to the file extension.
function resolveMimeType(mimetype, fileName) {
  const clean = String(mimetype || "")
    .trim()
    .toLowerCase();
  if (clean && clean !== "application/octet-stream") return clean;
  return /\.pdf$/i.test(fileName) ? "application/pdf" : clean || "application/octet-stream";
}

async function getUploadFolderId() {
  const explicitFolderId = (process.env.PABBLY_DRIVE_FOLDER_ID || "").trim();
  if (explicitFolderId) return explicitFolderId;

  if (driveFolderId) return driveFolderId;

  const drive = getDriveClient();
  const parentFolderId = (
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "root"
  ).trim();

  const existing = await drive.files.list({
    q: `name='${escapeDriveQuery(DRIVE_FOLDER_NAME)}' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: "files(id, name)",
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  if (existing.data.files?.length) {
    driveFolderId = existing.data.files[0].id;
    return driveFolderId;
  }

  const folder = await drive.files.create({
    requestBody: {
      name: DRIVE_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentFolderId],
    },
    fields: "id",
    supportsAllDrives: true,
  });

  driveFolderId = folder.data.id;
  return driveFolderId;
}

// Google Drive's public download links (uc?export=download) are served as
// application/octet-stream. Pabbly rejects those ("Invalid file type"), so we
// expose the file through this backend with the real MIME type instead.
function getFileToken(fileId) {
  const secret =
    process.env.PABBLY_FILE_SECRET || process.env.JWT_SECRET || "";
  if (!secret) return "";
  return createHmac("sha256", secret).update(String(fileId)).digest("hex");
}

function isValidFileToken(fileId, token) {
  const expected = getFileToken(fileId);
  if (!expected) return true; // no secret configured — keep old behaviour
  const provided = String(token || "");
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

function normalizeBaseUrl(value) {
  return String(value || "")
    .trim()
    .replace(/\/+$/, "");
}

function buildPublicFileUrl(fileId, baseUrl, fileName = null) {
  const base =
    normalizeBaseUrl(baseUrl) ||
    normalizeBaseUrl(process.env.PUBLIC_BASE_URL) ||
    normalizeBaseUrl(process.env.BACKEND_PUBLIC_URL) ||
    normalizeBaseUrl(process.env.RENDER_URL);

  if (!base) {
    throw new Error(
      "PUBLIC_BASE_URL is required to send PDFs through Pabbly. Set it to the public URL of this backend.",
    );
  }

  const token = getFileToken(fileId);
  const query = token ? `?token=${encodeURIComponent(token)}` : "";
  const safeName = fileName
    ? encodeURIComponent(
        String(fileName)
          .replace(/[\\/:*?"<>|]/g, "_")
          .trim(),
      )
    : "";

  // Include the real file name so providers that validate the URL extension
  // (Pabbly inspects the link before downloading it) see e.g. ".pdf".
  const path = `${base}/api/whatsapp/files/${encodeURIComponent(fileId)}${
    safeName ? `/${safeName}` : ""
  }`;

  return `${path}${query}`;
}

async function getPublicDriveFile(
  fileId,
  token,
  options = {},
) {
  if (!isValidFileToken(fileId, token)) {
    const error = new Error("Invalid or missing file token");
    error.statusCode = 403;
    throw error;
  }

  const drive = getDriveClient();

  const meta = await drive.files.get({
    fileId,
    fields: "id, name, mimeType, size",
    supportsAllDrives: true,
  });

  const name = meta.data.name || "document.pdf";
  const resolvedMime = resolveMimeType(meta.data.mimeType, name);

  // HEAD requests only need the headers; skip downloading the file body.
  if (options.metadataOnly) {
    return {
      stream: null,
      name,
      mimeType: resolvedMime,
      size: meta.data.size ? Number(meta.data.size) : null,
    };
  }

  const media = await drive.files.get(
    { fileId, alt: "media", supportsAllDrives: true },
    { responseType: "stream" },
  );

  return {
    stream: media.data,
    name,
    mimeType: resolvedMime,
    size: meta.data.size ? Number(meta.data.size) : null,
  };
}

async function uploadBufferToDrive(buffer, fileName, mimetype, options = {}) {
  const drive = getDriveClient();
  const folderId = await getUploadFolderId();

  const created = await drive.files.create({
    requestBody: {
      name: fileName,
      mimeType: mimetype,
      parents: [folderId],
    },
    media: {
      mimeType: mimetype,
      body: Readable.from(buffer),
    },
    fields: "id, webViewLink, webContentLink",
    supportsAllDrives: true,
  });

  const fileId = created.data.id;

  // WhatsApp/Pabbly must be able to download the file without signing in.
  await drive.permissions.create({
    fileId,
    requestBody: {
      role: "reader",
      type: "anyone",
    },
    supportsAllDrives: true,
  });

  return {
    fileId,
    url: buildPublicFileUrl(fileId, options.baseUrl, fileName),
    webViewLink: created.data.webViewLink || null,
  };
}

// =====================================================
// START / STATUS / DISCONNECT
// =====================================================

async function startWhatsAppSession(sessionId = SESSION_ID) {
  const status = getWhatsAppStatus(sessionId);

  if (status.status === "connected") {
    console.log(`WhatsApp provider ready: Pabbly (${status.mode})`);
  } else {
    console.warn(
      "WhatsApp provider not configured: set PABBLY_API_URL (and PABBLY_API_KEY for Chatflow) in .env",
    );
  }

  return status;
}

function getWhatsAppStatus(sessionId = SESSION_ID) {
  const configured = isConfigured();

  return {
    session_id: sessionId,
    provider: "pabbly",
    mode: isChatflowMode() ? "chatflow" : "webhook",
    status: configured ? "connected" : "not_configured",
    qr: null,
  };
}

async function disconnectWhatsApp() {
  return {
    success: true,
    provider: "pabbly",
    message:
      "Pabbly is a stateless API/webhook integration. There is no WhatsApp session to disconnect.",
  };
}

// =====================================================
// SEND TEXT
// =====================================================

async function sendMessage(number, message, options = {}) {
  const text = typeof message === "string" ? message.trim() : "";
  if (!text) throw new Error("Message is required");

  const formattedNumber = validateNumber(number);
  const referenceId = options.referenceId || randomUUID();
  const chatflow = isChatflowMode();

  const payload = chatflow
    ? {
        to: Number(formattedNumber),
        type: "text",
        message: text,
      }
    : {
        event: "whatsapp.send",
        type: "text",
        number: formattedNumber,
        to: formattedNumber,
        message: text,
        reference_id: referenceId,
        source: SOURCE,
        timestamp: new Date().toISOString(),
      };

  const result = await postToPabbly(payload);
  const { messageId: providerMessageId, providerStatus } = result;

  console.log(
    `Pabbly text sent: ${formattedNumber} | ref=${referenceId} | messageId=${providerMessageId || "n/a"} | HTTP ${result.httpStatus}`,
  );

  return {
    success: true,
    provider: "pabbly",
    mode: chatflow ? "chatflow" : "webhook",
    number: formattedNumber,
    referenceId,
    messageId: providerMessageId,
    providerStatus,
    httpStatus: result.httpStatus,
    response: result.data,
  };
}

// =====================================================
// SEND APPROVED TEMPLATE
// =====================================================

const TEMPLATE_VARIABLE = /\{\{\s*([\w]+)\s*\}\}/g;
const DEFAULT_IMAGE_HEADER_URL =
  "https://www.bhsquare.in/assets/bhsquare-logo-BlKM2gDN.png";

function httpsMediaUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // Invalid or missing URL.
  }
  return null;
}

function templateVariables(text) {
  const keys = [...new Set([...text.matchAll(TEMPLATE_VARIABLE)].map((m) => m[1]))];
  return keys.every((key) => /^\d+$/.test(key))
    ? keys.sort((a, b) => Number(a) - Number(b))
    : keys;
}

async function fetchPabblyTemplates() {
  assertConfigured();
  if (!isChatflowMode()) {
    const error = new Error("Listing Pabbly templates requires Chatflow mode");
    error.httpStatus = 503;
    throw error;
  }

  const endpoint = new URL(getEndpoint());
  endpoint.pathname = endpoint.pathname.replace(/\/messages\/?$/, "/templates");
  if (!endpoint.pathname.endsWith("/templates")) {
    const error = new Error("Set PABBLY_API_URL to the Chatflow /messages endpoint");
    error.httpStatus = 503;
    throw error;
  }
  endpoint.search = "";

  let templates;
  try {
    const { data } = await axios.get(endpoint.toString(), {
      headers: buildHeaders(),
      params: { all: "true" },
      timeout: PABBLY_TIMEOUT_MS,
      maxRedirects: 0,
    });
    templates = data?.data?.templates;
    if (!Array.isArray(templates)) throw new Error("Unexpected template list");
  } catch (error) {
    console.error("Pabbly template lookup failed:", error.response?.status || error.code || "invalid response");
    const unavailable = new Error("Could not fetch templates from Pabbly Chatflow");
    unavailable.httpStatus = 502;
    throw unavailable;
  }

  return templates
    .filter((row) => row?._id && row.name && String(row.status).toUpperCase() === "APPROVED")
    .map((row) => {
      const components = Array.isArray(row.components) ? row.components : [];
      const componentType = (part) => String(part?.type || "").toUpperCase();
      const body = components.find((part) => componentType(part) === "BODY");
      const header = components.find((part) => componentType(part) === "HEADER");
      const message = body?.text || "";
      const headerText = header?.text || "";
      const headerFormat = String(header?.format || "").toUpperCase();
      const mediaFormat = ["IMAGE", "VIDEO", "DOCUMENT"].includes(headerFormat)
        ? headerFormat
        : null;
      const buttons = components.find((part) => componentType(part) === "BUTTONS")?.buttons || [];
      const category = String(row.category || "").toUpperCase();
      const supported = Boolean(message) &&
        category !== "AUTHENTICATION" &&
        (!header || headerFormat === "TEXT" || mediaFormat !== null) &&
        components.every((part) => ["BODY", "HEADER", "FOOTER", "BUTTONS"].includes(componentType(part))) &&
        buttons.every((button) => ["QUICK_REPLY", "PHONE_NUMBER", "URL"].includes(componentType(button)) &&
          !button.url?.includes("{{"));

      return {
        id: row._id,
        name: row.name,
        language: row.language,
        type: category.toLowerCase(),
        message,
        headerText,
        bodyVariables: templateVariables(message),
        headerVariables: templateVariables(headerText),
        mediaFormat,
        defaultMediaUrl: mediaFormat === "IMAGE"
          ? httpsMediaUrl(process.env.PABBLY_DEFAULT_IMAGE_HEADER_URL) || DEFAULT_IMAGE_HEADER_URL
          : null,
        supported,
      };
    });
}

async function preparePabblyFollowup(selection) {
  function invalid(message) {
    const error = new Error(message);
    error.httpStatus = 400;
    throw error;
  }
  function params(values, keys, label) {
    if (!Array.isArray(values) || values.length !== keys.length ||
        values.some((value) => typeof value !== "string" || !value.trim())) {
      invalid(`Fill in all ${label} template variables`);
    }
    return values.map((value) => value.trim());
  }

  if (typeof selection?.id !== "string") invalid("Select a Pabbly template");
  const template = (await fetchPabblyTemplates()).find((row) => row.id === selection.id);
  if (!template?.supported) invalid("This Pabbly template is not available for follow-ups");

  const bodyParams = params(selection.bodyParams, template.bodyVariables, "body");
  const headerParams = params(selection.headerParams, template.headerVariables, "header");
  let link;
  if (template.mediaFormat) {
    const requestedLink = typeof selection.link === "string" ? selection.link.trim() : "";
    link = httpsMediaUrl(requestedLink) || (!requestedLink && template.defaultMediaUrl);
    if (!link) invalid(`Enter a public HTTPS URL for the ${template.mediaFormat.toLowerCase()} header`);
  }

  return {
    message: template.message.replace(TEMPLATE_VARIABLE, (match, key) =>
      bodyParams[template.bodyVariables.indexOf(key)] ?? match),
    options: {
      templateName: template.name,
      languageCode: template.language,
      bodyParams,
      headerParams,
      link,
    },
  };
}

async function sendTemplateMessage(number, options = {}) {
  const templateName = String(
    options.templateName || options.template_name || "",
  ).trim();
  if (!templateName) throw new Error("Template name is required");

  const formattedNumber = validateNumber(number);
  const referenceId = options.referenceId || randomUUID();
  const chatflow = isChatflowMode();

  const bodyParams = Array.isArray(options.bodyParams)
    ? options.bodyParams.map((v) => String(v))
    : [];
  const headerParams = Array.isArray(options.headerParams)
    ? options.headerParams.map((v) => String(v))
    : [];
  const headerImageUrl = String(
    options.headerImageUrl || options.header_image_url || options.link || "",
  ).trim();
  const fileName = String(options.fileName || options.filename || "").trim();

  const payload = chatflow
    ? {
        to: Number(formattedNumber),
        type: "template",
        templateName,
      }
    : {
        event: "whatsapp.send",
        type: "template",
        number: formattedNumber,
        to: formattedNumber,
        template_name: templateName,
        templateName,
        body_params: bodyParams,
        header_params: headerParams,
        media_url: headerImageUrl || null,
        link: headerImageUrl || null,
        filename: fileName || null,
        reference_id: referenceId,
        source: SOURCE,
        timestamp: new Date().toISOString(),
      };

  if (chatflow) {
    if (options.languageCode) payload.languageCode = options.languageCode;
    if (bodyParams.length) payload.bodyParams = bodyParams;
    if (headerParams.length) payload.headerParams = headerParams;
    if (headerImageUrl) payload.link = headerImageUrl;
    if (fileName) payload.filename = fileName;
  }

  const fallbackText = String(
    options.fallbackText || options.message || options.text || "",
  ).trim();
  const allowTextFallback =
    options.allowTextFallback !== false && Boolean(fallbackText);

  try {
    const result = await postToPabbly(payload);
    const { messageId: providerMessageId, providerStatus } = result;

    console.log(
      `Pabbly template sent: ${formattedNumber} | template=${templateName} | ref=${referenceId} | messageId=${providerMessageId || "n/a"} | HTTP ${result.httpStatus}`,
    );

    return {
      success: true,
      provider: "pabbly",
      mode: chatflow ? "chatflow" : "webhook",
      number: formattedNumber,
      referenceId,
      templateName,
      messageId: providerMessageId,
      providerStatus,
      httpStatus: result.httpStatus,
      fallback: null,
      response: result.data,
    };
  } catch (error) {
    if (!allowTextFallback || !canRetryAsText(error)) throw error;

    console.warn(
      `Pabbly rejected template "${templateName}" (${error.message}); retrying as a text message`,
    );

    const textResult = await sendMessage(formattedNumber, fallbackText, {
      referenceId,
    });

    return {
      ...textResult,
      templateName,
      fallback: "text",
      templateError: error.message,
    };
  }
}

// =====================================================
// SEND DOCUMENT / PDF
// =====================================================

function cleanFileName(name) {
  let fileName = String(name || "Estimation.pdf")
    .replace(/[\\/:*?"<>|]/g, "_")
    .trim();

  if (!fileName) fileName = "Estimation.pdf";
  if (!/\.pdf$/i.test(fileName)) fileName += ".pdf";

  return fileName;
}

function checkPdfSubmission(result, chatflow) {
  if (chatflow && !result.messageId?.startsWith("wamid.")) {
    const error = new Error(
      "Pabbly did not return a WhatsApp message ID. Check Chatflow before retrying; PDF submission could not be confirmed.",
    );
    error.httpStatus = 502;
    throw error;
  }
  return { ...result, deliveryStatus: "unconfirmed" };
}

async function sendDocument(number, file, options = {}) {
  assertConfigured();
  const formattedNumber = validateNumber(number);
  const fileName = cleanFileName(options.fileName);
  const mimetype = resolveMimeType(options.mimetype, fileName);
  const caption = String(options.caption || "").trim();
  const referenceId = options.referenceId || randomUUID();
  const chatflow = isChatflowMode();
  const requestedMode = String(options.mode || "").trim().toLowerCase();
  const templateName = String(
    options.templateName ||
      ((!requestedMode || requestedMode === "template") && process.env.PABBLY_PDF_TEMPLATE_NAME) || "",
  ).trim();
  const sendAsLink = options.sendAsLink === true || requestedMode === "link" ||
    (!requestedMode && !templateName && DOCUMENT_MODE === "link");
  const useTemplate = !sendAsLink && requestedMode !== "document" && Boolean(templateName);
  if ((requestedMode === "template" || useTemplate) && (!chatflow || !templateName)) {
    const error = new Error("PDF template mode requires Chatflow and an approved document-header template name");
    error.httpStatus = 400;
    throw error;
  }

  let fileUrl = options.url || options.fileUrl || null;
  let driveFileId = null;

  if (!fileUrl) {
    if (!file) throw new Error("Document file is required");

    const buffer = Buffer.isBuffer(file) ? file : fs.readFileSync(file);
    if (!buffer.length) throw new Error("Document file is empty");

    const uploaded = await uploadBufferToDrive(buffer, fileName, mimetype, {
      baseUrl: options.baseUrl,
    });
    fileUrl = uploaded.url;
    driveFileId = uploaded.fileId;
  }

  if (useTemplate) {
    const result = await sendTemplateMessage(formattedNumber, {
      referenceId,
      templateName,
      languageCode: options.languageCode || process.env.PABBLY_PDF_TEMPLATE_LANGUAGE,
      bodyParams: options.bodyParams,
      link: fileUrl,
      fileName,
      allowTextFallback: false,
    });
    return checkPdfSubmission({
      ...result,
      fileUrl,
      fileName,
      driveFileId,
      sentAs: "template",
    }, chatflow);
  }

  const allowTextFallback = options.fallbackToText !== false;

  const message = sendAsLink
    ? [caption, fileUrl].filter(Boolean).join("\n")
    : caption;

  let payload;

  if (chatflow) {
    if (sendAsLink) {
      payload = {
        to: Number(formattedNumber),
        type: "text",
        message,
      };
    } else {
      payload = {
        to: Number(formattedNumber),
        type: "document",
        link: fileUrl,
        filename: fileName,
      };
      if (caption) payload.caption = caption;
    }
  } else {
    payload = {
      event: "whatsapp.send",
      type: sendAsLink ? "text" : "document",
      number: formattedNumber,
      to: formattedNumber,
      message,
      caption,
      media_url: fileUrl,
      document_url: fileUrl,
      link: fileUrl,
      file_name: fileName,
      filename: fileName,
      mimetype,
      reference_id: referenceId,
      source: SOURCE,
      timestamp: new Date().toISOString(),
    };
  }

  try {
    const result = await postToPabbly(payload);
    const { messageId: providerMessageId, providerStatus } = result;

    console.log(
      `Pabbly PDF request: ${formattedNumber} | ${fileName} | ref=${referenceId} | messageId=${providerMessageId || "n/a"} | HTTP ${result.httpStatus}`,
    );

    return checkPdfSubmission({
      success: true,
      provider: "pabbly",
      mode: chatflow ? "chatflow" : "webhook",
      number: formattedNumber,
      referenceId,
      messageId: providerMessageId,
      providerStatus,
      fileUrl,
      fileName,
      driveFileId,
      sentAs: sendAsLink ? "link" : "document",
      fallback: null,
      httpStatus: result.httpStatus,
      response: result.data,
    }, chatflow);
  } catch (error) {
    if (sendAsLink || !allowTextFallback || !canRetryAsText(error) ||
        !/invalid (media link|file type)/i.test(error.message)) {
      throw error;
    }

    // Pabbly sometimes rejects valid PDFs with "Invalid media link" (for
    // example when it cannot read the Drive MIME type). The same file can
    // still be delivered as a normal text message containing the link.
    console.warn(
      `Pabbly rejected document "${fileName}" (${error.message}); retrying as a text link`,
    );

    const textResult = await sendMessage(
      formattedNumber,
      [caption, fileUrl].filter(Boolean).join("\n"),
      { referenceId },
    );

    return checkPdfSubmission({
      ...textResult,
      fileName,
      fileUrl,
      driveFileId,
      fallback: "text",
      sentAs: "link",
    }, chatflow);
  }
}

// =====================================================
// DELIVERY CALLBACK (optional)
//
// Configure Pabbly/Chatflow to call:
//   POST /api/whatsapp/pabbly/callback
//
// with any of these fields:
//   reference_id / referenceId / custom_id
//   message_id / messageId / wamid / provider_message_id
//   status / event / message_status
//   error / error_message
// =====================================================

async function recordPabblyCallback({
  referenceId = null,
  providerMessageId = null,
  status = null,
  error = null,
  payload = null,
}) {
  if (!referenceId && !providerMessageId) return null;

  const callbackPayload = {
    callback_received_at: new Date().toISOString(),
    last_status: status || null,
    callback: payload || null,
  };

  const [row] = await sequelize.query(
    `
    UPDATE whatsapp_followups
       SET provider_message_id = COALESCE(:providerMessageId, provider_message_id),
           provider_payload = COALESCE(provider_payload, '{}'::jsonb)
                              || CAST(:payload AS JSONB),
           last_error = CASE
                          WHEN :errorText IS NULL THEN last_error
                          ELSE :errorText
                        END,
           updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE (:referenceId IS NOT NULL
            AND provider_payload->>'reference_id' = :referenceId)
        OR (:providerMessageId IS NOT NULL
            AND provider_message_id = :providerMessageId)
     RETURNING *
    `,
    {
      type: QueryTypes.SELECT,
      replacements: {
        referenceId,
        providerMessageId,
        payload: JSON.stringify(callbackPayload),
        errorText: error ? String(error).slice(0, 2000) : null,
      },
    },
  );

  return row || null;
}

// =====================================================
// FOLLOW-UP TEMPLATES (unchanged database logic)
// =====================================================

const VALID_TEMPLATE_TYPES = [
  "simple",
  "good",
  "warm",
  "promo",
  "visit",
  "payment",
];

async function fetchFollowUpTemplates() {
  try {
    const data = await sequelize.query(
      `SELECT id, name, type, message,
              pabbly_template_name, pabbly_header_image_url,
              created_at, updated_at
       FROM follow_up_templates
       ORDER BY created_at DESC`,
      { type: sequelize.QueryTypes.SELECT },
    );

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Error fetching templates:", error);
    throw error;
  }
}

async function fetchFollowUpTemplateById(id) {
  try {
    if (!id) throw new Error("Template id is required");

    const rows = await sequelize.query(
      `SELECT id, name, type, message,
              pabbly_template_name, pabbly_header_image_url,
              created_at, updated_at
       FROM follow_up_templates
       WHERE id = :id
       LIMIT 1`,
      {
        replacements: { id },
        type: sequelize.QueryTypes.SELECT,
      },
    );

    return {
      success: true,
      data: rows[0] || null,
    };
  } catch (error) {
    console.error("Error fetching template:", error);
    throw error;
  }
}

async function createFollowUpTemplate({
  name,
  type,
  message,
  pabbly_template_name = null,
  pabbly_header_image_url = null,
}) {
  try {
    const cleanName = String(name || "").trim();
    const cleanMessage = String(message || "").trim();
    const cleanPabblyName =
      String(pabbly_template_name || "").trim() || null;
    const cleanHeaderUrl =
      String(pabbly_header_image_url || "").trim() || null;

    if (!cleanName) throw new Error("Template name is required");
    if (!cleanMessage) throw new Error("Template message is required");
    if (!VALID_TEMPLATE_TYPES.includes(type)) {
      throw new Error(`Invalid template type: ${type}`);
    }

    const [data] = await sequelize.query(
      `INSERT INTO follow_up_templates
         (name, type, message, pabbly_template_name, pabbly_header_image_url)
       VALUES
         (:name, :type, :message, :pabbly_template_name, :pabbly_header_image_url)
       RETURNING id, name, type, message,
                 pabbly_template_name, pabbly_header_image_url,
                 created_at, updated_at`,
      {
        replacements: {
          name: cleanName,
          type,
          message: cleanMessage,
          pabbly_template_name: cleanPabblyName,
          pabbly_header_image_url: cleanHeaderUrl,
        },
      },
    );

    return {
      success: true,
      data: data[0],
      message: "Template created successfully",
    };
  } catch (error) {
    console.error("Error creating template:", error);
    throw error;
  }
}

async function updateFollowUpTemplate({
  id,
  name,
  type,
  message,
  pabbly_template_name = null,
  pabbly_header_image_url = null,
}) {
  try {
    if (!id) throw new Error("Template id is required");

    const cleanName = String(name || "").trim();
    const cleanMessage = String(message || "").trim();
    const cleanPabblyName =
      String(pabbly_template_name || "").trim() || null;
    const cleanHeaderUrl =
      String(pabbly_header_image_url || "").trim() || null;

    if (!cleanName) throw new Error("Template name is required");
    if (!cleanMessage) throw new Error("Template message is required");
    if (!VALID_TEMPLATE_TYPES.includes(type)) {
      throw new Error(`Invalid template type: ${type}`);
    }

    const [data] = await sequelize.query(
      `UPDATE follow_up_templates
       SET name = :name,
           type = :type,
           message = :message,
           pabbly_template_name =
             COALESCE(:pabbly_template_name, pabbly_template_name),
           pabbly_header_image_url =
             COALESCE(:pabbly_header_image_url, pabbly_header_image_url),
           updated_at = NOW()
       WHERE id = :id
       RETURNING id, name, type, message,
                 pabbly_template_name, pabbly_header_image_url,
                 created_at, updated_at`,
      {
        replacements: {
          id,
          name: cleanName,
          type,
          message: cleanMessage,
          pabbly_template_name: cleanPabblyName,
          pabbly_header_image_url: cleanHeaderUrl,
        },
      },
    );

    if (!data.length) throw new Error("Template not found");

    return {
      success: true,
      data: data[0],
      message: "Template updated successfully",
    };
  } catch (error) {
    console.error("Error updating template:", error);
    throw error;
  }
}

// Used by the follow-up worker to decide between a template and free text.
async function getFollowUpTemplateConfig(id) {
  if (!id) return null;

  const [row] = await sequelize.query(
    `SELECT id, name, message, pabbly_template_name, pabbly_header_image_url
     FROM follow_up_templates
     WHERE id = :id
     LIMIT 1`,
    { type: QueryTypes.SELECT, replacements: { id } },
  );

  return row || null;
}

async function deleteFollowUpTemplate(id) {
  try {
    if (!id) throw new Error("Template id is required");

    const [data] = await sequelize.query(
      `DELETE FROM follow_up_templates
       WHERE id = :id
       RETURNING id`,
      {
        replacements: { id },
      },
    );

    if (!data.length) throw new Error("Template not found");

    return {
      success: true,
      data: data[0],
      message: "Template deleted successfully",
    };
  } catch (error) {
    console.error("Error deleting template:", error);
    throw error;
  }
}

module.exports = {
  startWhatsAppSession,
  getWhatsAppStatus,
  sendMessage,
  sendTemplateMessage,
  fetchPabblyTemplates,
  preparePabblyFollowup,
  sendDocument,
  getPublicDriveFile,
  disconnectWhatsApp,
  isConfigured,
  recordPabblyCallback,

  fetchFollowUpTemplates,
  fetchFollowUpTemplateById,
  createFollowUpTemplate,
  updateFollowUpTemplate,
  getFollowUpTemplateConfig,
  deleteFollowUpTemplate,
};
