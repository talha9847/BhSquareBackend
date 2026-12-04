# WhatsApp via Pabbly

The backend no longer uses Baileys. All WhatsApp sending goes through Pabbly.

Two modes are supported:

1. **Pabbly Chatflow direct API** (recommended, real WhatsApp API)
2. **Pabbly Connect workflow webhook** (Pabbly receives the data, then a workflow sends it)

The mode is auto-detected from `PABBLY_API_URL`. You can also force it with
`PABBLY_MODE=chatflow` or `PABBLY_MODE=webhook`.

## 1. Environment variables

```env
# Option A - Pabbly Chatflow direct API
PABBLY_API_URL=https://chatflow.pabbly.com/api/v1/messages
PABBLY_API_KEY=your_chatflow_api_token

# Option B - Pabbly Connect workflow webhook
# PABBLY_API_URL=https://connect.pabbly.com/workflow/webhook/xxxxxxxx

PABBLY_MODE=
PABBLY_TIMEOUT_MS=30000
PABBLY_DOCUMENT_MODE=document
# For estimates sent outside the 24-hour WhatsApp window:
PABBLY_PDF_TEMPLATE_NAME=
PABBLY_PDF_TEMPLATE_LANGUAGE=
PABBLY_DRIVE_FOLDER_ID=
PABBLY_DRIVE_FOLDER_NAME=WhatsApp Shares
PABBLY_CALLBACK_SECRET=
PABBLY_FILE_SECRET=
PUBLIC_BASE_URL=
WA_DEFAULT_COUNTRY_CODE=91

# Follow-up sending (optional)
WHATSAPP_FOLLOWUP_SEND_MODE=auto
WHATSAPP_FOLLOWUP_TEMPLATE_FALLBACK=true
```

- `PABBLY_API_KEY`: required for Chatflow. Get it from Pabbly Chatflow →
  **Settings → API & Webhooks**.
- `PABBLY_DOCUMENT_MODE`:
  - `document` (default): sends a WhatsApp document attachment through Chatflow,
    or sends `type: "document"` + `media_url` to a Connect workflow.
  - `link`: sends the PDF link as a normal text message. Use this if your
    Connect workflow/provider cannot send documents.
- `PABBLY_PDF_TEMPLATE_NAME` / `PABBLY_PDF_TEMPLATE_LANGUAGE`: optional Chatflow
  defaults for `/share-pdf`. Use an approved **document-header** template whose
  wording is appropriate for solar estimates. The estimate screen does not send
  body variables, so use a template with none for that screen. When configured,
  the template takes precedence over `PABBLY_DOCUMENT_MODE` unless the request
  explicitly selects `document` or `link`.
- `PABBLY_DRIVE_FOLDER_ID`: optional. If empty, the backend creates/reuses a
  `WhatsApp Shares` folder under `GOOGLE_DRIVE_ROOT_FOLDER_ID`.
- `PABBLY_CALLBACK_SECRET`: optional shared secret for the delivery callback.
- `PABBLY_FILE_SECRET`: optional HMAC secret used to protect public PDF links.
  If empty, `JWT_SECRET` is used.
- `PUBLIC_BASE_URL`: public URL of this backend, with no trailing slash. Required
  when Pabbly must download an uploaded PDF. If empty, `BACKEND_PUBLIC_URL`,
  `RENDER_URL`, then the request's `Host` header are used (in that order). For
  local PDF tests, run a tunnel (for example
  `cloudflared tunnel --url http://localhost:3000`) and set this to the tunnel
  URL.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` must be
  valid because PDFs are uploaded to Google Drive before sending.

## 2. Option A - Pabbly Chatflow API

No workflow is required. The backend calls:

```
POST https://chatflow.pabbly.com/api/v1/messages
Authorization: Bearer <PABBLY_API_KEY>
Content-Type: application/json
```

Text payload sent by the backend:

```json
{
  "to": 919876543210,
  "type": "text",
  "message": "Hello from BhSquare"
}
```

Document payload sent by the backend:

```json
{
  "to": 919876543210,
  "type": "document",
  "link": "https://your-backend.example.com/api/whatsapp/files/FILE_ID/Estimation.pdf?token=...",
  "caption": "Here is your solar estimation.",
  "filename": "Estimation.pdf"
}
```

The PDF is uploaded to Google Drive, made public, and then served through
`GET /api/whatsapp/files/:fileId`. This proxy is required because Google Drive's
public download links return `Content-Type: application/octet-stream`, which
Pabbly rejects. The proxy streams the file with `Content-Type: application/pdf`
and checks an HMAC token.

The route is public (Pabbly cannot send your auth cookie), but the token makes
the link unguessable. Set `PUBLIC_BASE_URL` if the backend is behind a proxy or
if you are testing from localhost.

## 3. Option B - Pabbly Connect workflow

Create a Pabbly Connect workflow:

1. **Trigger:** `Webhook by Pabbly` → copy the webhook URL into `PABBLY_API_URL`.
2. **Action:** `WhatsApp Cloud API` or `Pabbly Chatflow` → send text/document.
3. Map the incoming fields:

### Text event

```json
{
  "event": "whatsapp.send",
  "type": "text",
  "number": "919876543210",
  "to": "919876543210",
  "message": "Hello from BhSquare",
  "reference_id": "uuid",
  "source": "bhsquare-backend",
  "timestamp": "2026-12-04T10:00:00.000Z"
}
```

Map WhatsApp recipient to `number` (or `to`) and message text to `message`.

### Document event

```json
{
  "event": "whatsapp.send",
  "type": "document",
  "number": "919876543210",
  "to": "919876543210",
  "message": "Here is your solar estimation.",
  "caption": "Here is your solar estimation.",
  "media_url": "https://your-backend.example.com/api/whatsapp/files/FILE_ID/Estimation.pdf?token=...",
  "document_url": "https://your-backend.example.com/api/whatsapp/files/FILE_ID/Estimation.pdf?token=...",
  "link": "https://your-backend.example.com/api/whatsapp/files/FILE_ID/Estimation.pdf?token=...",
  "file_name": "Estimation.pdf",
  "filename": "Estimation.pdf",
  "mimetype": "application/pdf",
  "reference_id": "uuid",
  "source": "bhsquare-backend",
  "timestamp": "2026-12-04T10:00:00.000Z"
}
```

For a Pabbly Chatflow action inside Connect, map:
- recipient → `number`
- document link → `link` / `media_url`
- filename → `filename` / `file_name`
- caption → `caption` / `message`

If the provider only supports text, set `PABBLY_DOCUMENT_MODE=link`; the backend
will put the Drive link inside `message`.

### Pabbly Connect limits

- Maximum webhook payload: **500 KB**. PDFs are sent as Drive links, not binary.
- Rate limit: **400 webhook requests/minute per workflow**.
- A `200 OK` means Pabbly received the data, not necessarily that WhatsApp
  delivered it.

## 4. Delivery status callback (optional)

Point Pabbly Chatflow webhooks or a Pabbly Connect action to:

```
POST https://your-backend.com/api/whatsapp/pabbly/callback
```

Accepted body fields (any common variant):

```json
{
  "reference_id": "followup-123-attempt-1",
  "message_id": "wamid.xxxx",
  "status": "delivered",
  "error": null
}
```

Also accepted: `referenceId`, `custom_id`, `messageId`, `wamid`,
`provider_message_id`, `event`, `message_status`, `error_message`.

If `PABBLY_CALLBACK_SECRET` is set, send it in the `x-pabbly-secret` header
(or as `secret` in the body). The callback updates the matching
`whatsapp_followups` row's `provider_payload` and `provider_message_id`.

## 5. Backend endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/whatsapp/status` | Pabbly configuration status |
| POST | `/api/whatsapp/logout` | No-op (Pabbly has no session) |
| POST | `/api/whatsapp/send` | Send any text `{ number, message }` or an approved template |
| POST | `/api/whatsapp/share-pdf` | Send PDF (`pdf` file or `pdf_url`) |
| GET | `/api/whatsapp/files/:fileId` | Token-protected PDF proxy for Pabbly |
| GET | `/api/whatsapp/files/:fileId/:fileName` | Same proxy with a file extension in the URL |
| POST | `/api/whatsapp/pabbly/callback` | Delivery status callback |

### Any message vs. an approved template

`POST /api/whatsapp/send` is **not** limited to templates created in Pabbly.
Send a `message` without a template name to use plain text:

```json
{ "number": "919876543210", "message": "Any text you want" }
```

A Pabbly/WhatsApp template is used only when `templateName` is present, or when
you explicitly ask for it:

```json
{
  "number": "919876543210",
  "templateName": "followup",
  "bodyParams": ["Customer Name"],
  "fallbackToText": true,
  "message": "Optional text to use if the template is rejected"
}
```

Options:

- `mode`: `"text"` or `"template"`. Overrides the automatic choice.
- `fallbackToText`: defaults to `true`. If Pabbly rejects the template (for
  example because it is missing or not approved), the same `message` is sent
  as plain text instead of failing the request.

The same fallback applies to PDFs. If Pabbly rejects a document with
`Invalid media link` / `Invalid file type application/octet-stream`, the
backend retries automatically as a text message containing the caption and the
download link. You can also request link mode with `mode: "link"` or by setting
`PABBLY_DOCUMENT_MODE=link`. The response's `data.sentAs` distinguishes a
`link` from a `document`.

> WhatsApp itself still requires an approved template for business-initiated
> messages outside the 24-hour customer-service window. The backend can now
> send any text, but Meta may not deliver free text outside that window. Use a
> template when delivery is mandatory.

`POST /api/whatsapp/share-pdf` accepts multipart form data:

```
number=919876543210
caption=Here is your solar estimation.
pdf=<file>
```

Or JSON/body with an already-public URL:

```
number=919876543210
pdf_url=https://example.com/estimation.pdf
```

For delivery outside the 24-hour window, configure the default PDF template
above or send `mode: "template"`, `templateName`, and `languageCode` to
`/share-pdf`. Supply `bodyParams` as an array (a JSON-encoded array in multipart)
if the approved template requires them. The PDF becomes the document header; the
template's approved body replaces the free-form caption. A rejected PDF template
does not fall back to free-form text.

A `202 Accepted` response means submission only. Check `data.sentAs` (`document`,
`link`, or `template`) and look up `data.messageId` in Chatflow to verify delivery
or inspect the failure reason. A Chatflow response without a message ID is
reported as unconfirmed, not retried. For Connect, check the workflow's WhatsApp
action in Task History. In the Leads screen, mark the estimation as sent only
after confirming it reached the recipient.

Send an approved template through the same endpoint:

```bash
curl -X POST http://localhost:3000/api/whatsapp/send \
  -H "Content-Type: application/json" \
  -d '{
    "number": "919876543210",
    "templateName": "followup",
    "headerImageUrl": "https://www.bhsquare.in/assets/bhsquare-logo-BlKM2gDN.png",
    "bodyParams": ["Customer Name"]
  }'
```

## 6. Test

Run `node --test test/whatsapp.test.js` for mocked sends (no messages are sent).

For a live PDF smoke test, first send a WhatsApp reply to the connected business
number from the test phone, then run the command below with a non-sensitive
sample PDF and confirm receipt on the phone. For an out-of-window test, configure
an approved document-header template instead.

```bash
curl -X POST "$BACKEND_URL/api/whatsapp/share-pdf" \
  -F "number=$WHATSAPP_TEST_NUMBER" \
  -F "pdf=@sample.pdf;type=application/pdf" \
  -F "caption=PDF delivery test"
```

Text:

```bash
curl -X POST http://localhost:3000/api/whatsapp/send \
  -H "Content-Type: application/json" \
  -d '{"number":"9876543210","message":"Test from Pabbly"}'
```

Status:

```bash
curl http://localhost:3000/api/whatsapp/status
```

## 7. Important WhatsApp rule

Business-initiated messages (including scheduled follow-ups) require an
**approved WhatsApp template** when the customer has not messaged the business
in the last 24 hours. Free-form text only works inside that 24-hour window.

Pabbly may return `200` and a `wamid` even when Meta later drops a free-form
message. The message will not arrive. Use an approved template for anything
that must reach a customer outside the window.

The `followup` template in this Pabbly account is approved and can be sent
through Chatflow as:

```json
{
  "to": 919876543210,
  "type": "template",
  "templateName": "followup",
  "link": "https://www.bhsquare.in/assets/bhsquare-logo-BlKM2gDN.png",
  "bodyParams": ["Customer Name"]
}
```

The `link` is required because that template has an image header. To send a
different message, create and get approval for a matching template in Pabbly
Chatflow / WhatsApp Manager first.

## 8. Scheduled follow-ups with templates

On **Leads → WhatsApp follow-up**, the picker loads approved templates directly
from the connected Pabbly Chatflow account. It does not use the app's
Follow-up Templates list. Fill any variables. Image headers use the BhSquare
logo automatically; set `PABBLY_DEFAULT_IMAGE_HEADER_URL` to a public HTTPS
image URL to change it. Document and video headers still require a link.
The selected template is sent as an
approved template, even when `WHATSAPP_FOLLOWUP_SEND_MODE=text` is set.
Custom messages remain available without a template. Templates requiring
unsupported fields (for example, carousel cards or dynamic buttons) appear
but can't be selected.

Before deploying, apply
[`migrations/20261204_whatsapp_pabbly_templates.sql`](migrations/20261204_whatsapp_pabbly_templates.sql)
to the database, then deploy the backend and frontend. The admin-only
`GET /api/whatsapp-followups/pabbly-templates` endpoint uses the backend's
existing Chatflow API key.

### Legacy app templates

Each row in `follow_up_templates` can map to an approved Pabbly template:

- `pabbly_template_name`: for example `followup`.
- `pabbly_header_image_url`: required for templates with an image header.

When a follow-up is scheduled with that `template_id`, the worker calls
`sendTemplateMessage` instead of `sendMessage`. The first `{name}` placeholder
is filled from the lead's `customer_name`.

The approved `followup` template is already available in the app as
**Gujarati Referral (approved)**. Select it when scheduling a follow-up and it
will be delivered outside the 24-hour window.

The **Simple** template has no Pabbly mapping, so it still sends free text. To
make it deliverable, create an approved template with the same body in Pabbly
Chatflow / WhatsApp Manager, then set its mapping:

```sql
UPDATE follow_up_templates
   SET pabbly_template_name = 'your_approved_template_name',
       pabbly_header_image_url = 'https://...'
 WHERE id = 1;
```

### Follow-up send mode

The worker can also send the app template's own message as free text, without
creating a matching template in Pabbly. Control it with environment variables:

```env
# auto (default) = mapped Pabbly template when available, otherwise text
# text           = always send the follow-up message as free text
WHATSAPP_FOLLOWUP_SEND_MODE=auto

# If a mapped template is rejected, retry as plain text (default: true).
WHATSAPP_FOLLOWUP_TEMPLATE_FALLBACK=true
```

Set `WHATSAPP_FOLLOWUP_SEND_MODE=text` if you never want the worker to depend on
Pabbly-created templates. This sends the final text saved when the follow-up
was scheduled.

> Free text delivery outside WhatsApp's 24-hour window is still subject to
> Meta's template policy. The worker fallback keeps the follow-up from failing
> when Pabbly rejects a template, but it cannot bypass Meta's delivery rules.
