const assert = require("node:assert/strict");
const { test } = require("node:test");
const axios = require("axios");

process.env.PABBLY_MODE = "chatflow";
process.env.PABBLY_API_URL = "https://chatflow.example.test/api/v1/messages";
process.env.PABBLY_API_KEY = "test-key";
process.env.PABBLY_DOCUMENT_MODE = "document";
process.env.WA_DEFAULT_COUNTRY_CODE = "91";
process.env.WHATSAPP_FOLLOWUP_SEND_MODE = "text";
delete process.env.PABBLY_PDF_TEMPLATE_NAME;
delete process.env.PABBLY_PDF_TEMPLATE_LANGUAGE;
require.cache[require.resolve("../config/db")] = {
  exports: { query: () => assert.fail("Unexpected database query") },
};

const service = require("../services/whatsappService");
const followups = require("../services/whatsappFollowupService");
const worker = require("../workers/whatsappFollowupWorker");
const controller = require("../controllers/whatsappController");
const followupController = require("../controllers/whatsappFollowupController");
const PDF_TEST_NUMBER = "9106704675";
const PDF_TEST_URL = "https://example.test/estimate.pdf";

async function submitPdf(overrides = {}) {
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      return { status: this.statusCode, body };
    },
  };
  return controller.sharePdfDirectly({
    body: { number: PDF_TEST_NUMBER, pdf_url: PDF_TEST_URL, ...overrides },
  }, res);
}

function rejection(status, message) {
  return Object.assign(new Error(message), {
    response: { status, data: { status: "error", message } },
  });
}

test("explicit text mode sends custom text even with a template name", async (t) => {
  const post = t.mock.method(axios, "post", async () => ({
    status: 200,
    data: { message_id: "wamid.text" },
  }));
  const res = {
    status(code) {
      assert.equal(code, 200);
      return this;
    },
    json(body) {
      assert.equal(body.data.messageId, "wamid.text");
    },
  };
  await controller.sendMessage({
    body: {
      number: "919876543210",
      mode: "text",
      templateName: "unused",
      message: "Custom reply",
    },
  }, res);
  assert.deepEqual(post.mock.calls[0].arguments[1], {
    to: 919876543210,
    type: "text",
    message: "Custom reply",
  });
});

test("text-mode worker sends the saved message without looking up a template", async (t) => {
  const send = t.mock.method(service, "sendMessage", async () => ({ messageId: "wamid.followup" }));
  t.mock.method(followups, "markFollowupSent", async () => {});
  t.mock.method(followups, "logFollowupSuccess", async () => {});
  const result = await worker._processOne({
    id: 80,
    attempts: 1,
    template_id: 4,
    lead_id: 3,
    whatsapp_number: "919876543210",
    message: "Saved reply",
  });
  assert.equal(result.status, "sent");
  assert.equal(send.mock.calls[0].arguments[1], "Saved reply");
});

test("PDF MIME rejection falls back to a link; gateway failure does not retry", async (t) => {
  const url = "https://example.test/estimate.pdf";
  const post = t.mock.method(axios, "post", async (_url, payload) => {
    if (payload.type === "document") {
      throw rejection(400, "Invalid media link: Invalid file type application/octet-stream");
    }
    return { status: 200, data: { message_id: "wamid.link" } };
  });
  const result = await service.sendDocument("919876543210", null, { url, caption: "Estimate" });
  assert.equal(result.sentAs, "link");
  assert.equal(post.mock.calls.length, 2);
  assert.equal(post.mock.calls[1].arguments[1].message, `Estimate\n${url}`);

  post.mock.mockImplementation(async () => { throw rejection(502, "Bad gateway"); });
  await assert.rejects(service.sendDocument("919876543210", null, { url }), { httpStatus: 502 });
  assert.equal(post.mock.calls.length, 3);
});

test("PDF submission normalizes the local test number and does not claim delivery", async (t) => {
  const post = t.mock.method(axios, "post", async () => ({
    status: 200,
    data: { status: "success", data: { metaResponse: { messages: [{ id: "wamid.pdf" }] } } },
  }));
  const { status, body } = await submitPdf({ caption: "Estimate" });
  assert.equal(status, 202);
  assert.equal(body.success, true);
  assert.match(body.message, /delivery is not confirmed/i);
  assert.equal(body.data.number, "919106704675");
  assert.equal(body.data.messageId, "wamid.pdf");
  assert.equal(body.data.deliveryStatus, "unconfirmed");
  assert.deepEqual(post.mock.calls[0].arguments[1], {
    to: 919106704675,
    type: "document",
    link: PDF_TEST_URL,
    filename: "Estimation.pdf",
    caption: "Estimate",
  });
});

test("PDF submission surfaces nested Meta rejection and does not retry when the ID is missing", async (t) => {
  t.mock.method(console, "error", () => {});
  const post = t.mock.method(axios, "post", async () => ({
    status: 200,
    data: { success: true, data: { metaResponse: { error: { code: 131047, message: "Re-engagement message" } } } },
  }));
  const rejected = await submitPdf();
  assert.equal(rejected.status, 502);
  assert.equal(rejected.body.success, false);
  assert.match(rejected.body.message, /Re-engagement message/);
  assert.match(rejected.body.message, /ask the recipient to reply/i);
  assert.equal(post.mock.calls.length, 1);

  post.mock.mockImplementation(async () => ({
    status: 200,
    data: { success: true, id: "pabbly-request-id" },
  }));
  const unconfirmed = await submitPdf();
  assert.equal(unconfirmed.status, 502);
  assert.equal(unconfirmed.body.success, false);
  assert.match(unconfirmed.body.message, /did not return a WhatsApp message ID/);
  assert.equal(post.mock.calls.length, 2);
});

test("configured PDF template uses the document link without a free-form fallback", async (t) => {
  process.env.PABBLY_PDF_TEMPLATE_NAME = "solar_estimate";
  process.env.PABBLY_PDF_TEMPLATE_LANGUAGE = "en";
  t.after(() => {
    delete process.env.PABBLY_PDF_TEMPLATE_NAME;
    delete process.env.PABBLY_PDF_TEMPLATE_LANGUAGE;
  });
  const post = t.mock.method(axios, "post", async () => ({
    status: 200,
    data: { message_id: "wamid.estimate-template" },
  }));
  const { status, body } = await submitPdf({ bodyParams: '["Asha"]' });
  assert.equal(status, 202);
  assert.equal(body.data.sentAs, "template");
  assert.deepEqual(post.mock.calls[0].arguments[1], {
    to: 919106704675,
    type: "template",
    templateName: "solar_estimate",
    languageCode: "en",
    bodyParams: ["Asha"],
    link: PDF_TEST_URL,
    filename: "Estimation.pdf",
  });

  post.mock.mockImplementation(async () => { throw rejection(400, "Invalid media link"); });
  await assert.rejects(service.sendDocument(PDF_TEST_NUMBER, null, { url: PDF_TEST_URL }), {
    httpStatus: 400,
  });
  assert.equal(post.mock.calls.length, 2);
});

test("loads approved Chatflow templates and prepares their exact send options", async (t) => {
  const get = t.mock.method(axios, "get", async () => ({
    data: {
      data: {
        templates: [
          {
            _id: "approved-1",
            name: "solar_followup",
            language: "gu",
            status: "APPROVED",
            components: [
              { type: "HEADER", format: "image" },
              { type: "BODY", text: "Hi {{1}}, your estimate is {{2}}." },
              { type: "BUTTONS", buttons: [{ type: "quick_reply" }, { type: "url", url: "https://example.test" }] },
            ],
          },
          { _id: "pending-1", name: "pending_template", status: "PENDING" },
        ],
      },
    },
  }));
  const templates = await service.fetchPabblyTemplates();
  assert.deepEqual(templates.map((row) => row.id), ["approved-1"]);
  assert.equal(templates[0].supported, true);
  assert.equal(templates[0].mediaFormat, "IMAGE");
  assert.equal(get.mock.calls[0].arguments[0], "https://chatflow.example.test/api/v1/templates");
  assert.deepEqual(get.mock.calls[0].arguments[1].params, { all: "true" });
  const result = await service.preparePabblyFollowup({
    id: "approved-1",
    bodyParams: ["Asha", "ready"],
    headerParams: [],
    link: "https://example.test/solar.png",
  });
  assert.equal(result.message, "Hi Asha, your estimate is ready.");
  assert.equal(result.options.languageCode, "gu");
  assert.equal(result.options.link, "https://example.test/solar.png");
  const withDefaultImage = await service.preparePabblyFollowup({
    id: "approved-1",
    bodyParams: ["Asha", "ready"],
    headerParams: [],
    link: "",
  });
  assert.ok(templates[0].defaultMediaUrl);
  assert.equal(withDefaultImage.options.link, templates[0].defaultMediaUrl);
  await assert.rejects(service.preparePabblyFollowup({ id: "pending-1" }), { httpStatus: 400 });
});

test("an explicitly scheduled Pabbly template is sent even in text mode", async (t) => {
  const post = t.mock.method(axios, "post", async () => ({
    status: 200,
    data: { message_id: "wamid.template" },
  }));
  t.mock.method(followups, "markFollowupSent", async () => {});
  t.mock.method(followups, "logFollowupSuccess", async () => {});
  const result = await worker._processOne({
    id: 81,
    attempts: 1,
    whatsapp_number: "919876543210",
    message: "Hi Asha",
    pabbly_template: { templateName: "solar_followup", languageCode: "gu", bodyParams: ["Asha"] },
  });
  assert.equal(result.status, "sent");
  assert.deepEqual(post.mock.calls[0].arguments[1], {
    to: 919876543210,
    type: "template",
    templateName: "solar_followup",
    languageCode: "gu",
    bodyParams: ["Asha"],
  });
});

test("follow-up detail does not query the database for a non-ID path", async () => {
  const res = {
    status(code) {
      assert.equal(code, 404);
      return this;
    },
    json(body) {
      assert.equal(body.message, "Follow-up not found");
    },
  };
  await followupController.fetchFollowupById({ params: { id: "pabbly-templates" } }, res);
});

test("follow-up detail and logs use the configured database", async (t) => {
  const row = { id: "80" };
  const db = require("../config/db");
  const query = t.mock.method(db, "query", async () => [row]);
  const res = {
    status(code) {
      assert.equal(code, 200);
      return this;
    },
    json(body) {
      return body.data;
    },
  };
  const req = { params: { id: "80" } };
  assert.deepEqual(await followupController.fetchFollowupById(req, res), row);
  assert.deepEqual(await followupController.fetchFollowupLogs(req, res), [row]);
  assert.equal(query.mock.calls.length, 2);
});
