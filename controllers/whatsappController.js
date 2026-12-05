const whatsappService = require("../services/whatsappService");

function errorStatus(error) {
  if (error?.code === "PABBLY_NOT_CONFIGURED") return 503;
  if (error?.code === "PABBLY_RATE_LIMITED") return 429;
  if (error?.httpStatus) return error.httpStatus;
  return 500;
}

function getPublicBaseUrl(req) {
  const configured = (
    process.env.PUBLIC_BASE_URL ||
    process.env.BACKEND_PUBLIC_URL ||
    process.env.RENDER_URL ||
    ""
  ).trim();

  if (configured) return configured.replace(/\/+$/, "");

  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  const protocol = forwardedProto || req.protocol || "http";
  return `${protocol}://${req.get("host")}`;
}

function getWhatsAppQR(req, res) {
  return res.status(200).json({
    success: true,
    ...whatsappService.getWhatsAppStatus(),
  });
}

async function logoutWhatsApp(req, res) {
  try {
    const result = await whatsappService.disconnectWhatsApp();

    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

const sendMessage = async (req, res) => {
  console.log("i am hittttttttttttttttttttttttttttttttt");
  try {
    const {
      number,
      message,
      templateName,
      template_name,
      bodyParams,
      headerParams,
      headerImageUrl,
      header_image_url,
      link,
      filename,
      mode,
      fallbackToText,
    } = req.body || {};

    const template = String(templateName || template_name || "").trim();
    const requestedMode = String(mode || "")
      .trim()
      .toLowerCase();
    const wantsTemplate =
      requestedMode !== "text" &&
      (requestedMode === "template" || Boolean(template));
    const text = typeof message === "string" ? message.trim() : "";

    if (!number) {
      return res.status(400).json({
        success: false,
        message: "Number is required",
      });
    }

    if (wantsTemplate && !template) {
      return res.status(400).json({
        success: false,
        message: "templateName is required for template mode",
      });
    }

    if (!wantsTemplate && !text) {
      return res.status(400).json({
        success: false,
        message: "message is required for text mode",
      });
    }

    // Any message can be sent as text. Approved templates are optional and
    // are only used when a templateName is supplied (or mode=template).
    const result = wantsTemplate
      ? await whatsappService.sendTemplateMessage(number, {
          templateName: template,
          bodyParams,
          headerParams,
          headerImageUrl: headerImageUrl || header_image_url || link,
          fileName: filename,
          fallbackText: text,
          allowTextFallback: fallbackToText !== false,
        })
      : await whatsappService.sendMessage(number, text);

    return res.status(200).json({
      success: true,
      message:
        result?.fallback === "text"
          ? "WhatsApp template was not accepted; the message was sent as text"
          : wantsTemplate
            ? "WhatsApp template sent successfully"
            : "WhatsApp message sent successfully",
      data: result,
    });
  } catch (error) {
    console.error("WhatsApp send error:", error);

    return res.status(errorStatus(error)).json({
      success: false,
      message: error.message || "Failed to send WhatsApp message",
    });
  }
};

const sharePdfDirectly = async (req, res) => {
  try {
    const {
      number,
      caption,
      pdf_url,
      file_name,
      mode,
      fallbackToText,
      templateName,
      languageCode,
      bodyParams,
    } = req.body || {};
    const file = req.file; // Optional PDF buffer from the frontend

    if (!number) {
      return res
        .status(400)
        .json({ success: false, message: "Number is required" });
    }
    if (!file && !pdf_url) {
      return res.status(400).json({
        success: false,
        message: "Either a PDF file or pdf_url is required",
      });
    }

    let templateBodyParams = bodyParams;
    if (typeof bodyParams === "string") {
      try {
        templateBodyParams = JSON.parse(bodyParams);
      } catch {
        templateBodyParams = null;
      }
    }
    if (bodyParams !== undefined && !Array.isArray(templateBodyParams)) {
      return res.status(400).json({
        success: false,
        message:
          "bodyParams must be an array (JSON-encoded in multipart requests)",
      });
    }

    // If a public URL is already available, use it directly.
    // Otherwise upload the PDF to Google Drive and send that link to Pabbly.
    const result = await whatsappService.sendDocument(
      number,
      file ? file.buffer : null,
      {
        fileName: file_name || file?.originalname || "Estimation.pdf",
        mimetype: file?.mimetype || "application/pdf",
        caption: caption || "Here is your solar estimation.",
        url: file ? undefined : pdf_url,
        baseUrl: file ? getPublicBaseUrl(req) : undefined,
        mode,
        templateName,
        languageCode,
        bodyParams: templateBodyParams,
        fallbackToText: ![false, "false"].includes(fallbackToText),
      },
    );

    return res.status(202).json({
      success: true,
      message:
        result.sentAs === "link"
          ? "PDF link submitted. WhatsApp delivery is not confirmed."
          : "PDF attachment submitted. WhatsApp delivery is not confirmed.",
      data: result,
    });
  } catch (error) {
    console.error("Share PDF Error:", error);
    return res.status(errorStatus(error)).json({
      success: false,
      message: error.message || "Failed to send PDF",
    });
  }
};

// Public, token-protected proxy for PDFs stored in Google Drive.
// Drive serves public downloads as application/octet-stream, which Pabbly
// rejects; streaming through here keeps the real Content-Type.
async function streamPabblyFile(req, res) {
  try {
    const { fileId } = req.params;
    const file = await whatsappService.getPublicDriveFile(
      fileId,
      req.query.token,
      { metadataOnly: req.method === "HEAD" },
    );

    const safeName = String(file.name || "document.pdf").replace(
      /["\\]|[^\x20-\x7e]/g,
      "_",
    );

    res.setHeader("Content-Type", file.mimeType || "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (file.size) res.setHeader("Content-Length", String(file.size));

    if (req.method === "HEAD") {
      if (file.stream) file.stream.destroy();
      return res.status(200).end();
    }

    if (!file.stream) {
      return res.status(502).json({
        success: false,
        message: "Failed to download file from Google Drive",
      });
    }

    file.stream.on("error", (error) => {
      console.error("Drive file stream error:", error);
      if (!res.headersSent) {
        res.status(502).json({
          success: false,
          message: "Failed to download file from Google Drive",
        });
      } else {
        res.destroy(error);
      }
    });

    return file.stream.pipe(res);
  } catch (error) {
    console.error("Stream Pabbly file error:", error);
    const status = error.statusCode || error.response?.status || 500;
    return res.status(status).json({
      success: false,
      message: error.message || "Failed to stream file",
    });
  }
}

async function createFollowUpTemplate(req, res) {
  try {
    const {
      name,
      type,
      message,
      pabbly_template_name,
      pabbly_header_image_url,
    } = req.body;

    if (!name?.trim() || !type || !message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "name, type and message are required",
      });
    }

    const result = await whatsappService.createFollowUpTemplate({
      name: name.trim(),
      type,
      message: message.trim(),
      pabbly_template_name,
      pabbly_header_image_url,
    });

    return res.status(201).json(result);
  } catch (error) {
    console.error("Error creating follow-up template:", error);

    if (error.parent?.code === "23505" || error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Template name already exists",
      });
    }

    if (error.parent?.code === "23514" || error.code === "23514") {
      return res.status(400).json({
        success: false,
        message: "Invalid template type",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to create template",
    });
  }
}

// FETCH ALL
async function fetchAllFollowUpTemplates(req, res) {
  try {
    const result = await whatsappService.fetchFollowUpTemplates();

    return res.status(200).json(result);
  } catch (error) {
    console.error("Error fetching follow-up templates:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch templates",
    });
  }
}

// FETCH BY ID
async function fetchFollowUpTemplateById(req, res) {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Template id is required",
      });
    }

    const result = await whatsappService.fetchFollowUpTemplateById(id);

    if (!result.data) {
      return res.status(404).json({
        success: false,
        message: "Template not found",
      });
    }

    return res.status(200).json(result);
  } catch (error) {
    console.error("Error fetching follow-up template:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch template",
    });
  }
}

// UPDATE
async function updateFollowUpTemplate(req, res) {
  try {
    const { id } = req.params;
    const {
      name,
      type,
      message,
      pabbly_template_name,
      pabbly_header_image_url,
    } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Template id is required",
      });
    }

    if (!name?.trim() || !type || !message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "name, type and message are required",
      });
    }

    const result = await whatsappService.updateFollowUpTemplate({
      id,
      name: name.trim(),
      type,
      message: message.trim(),
      pabbly_template_name,
      pabbly_header_image_url,
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error("Error updating follow-up template:", error);

    if (error.parent?.code === "23505" || error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Template name already exists",
      });
    }

    if (error.parent?.code === "23514" || error.code === "23514") {
      return res.status(400).json({
        success: false,
        message: "Invalid template type",
      });
    }

    if (error.message === "Template not found") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to update template",
    });
  }
}

// =====================================================
// PABBLY DELIVERY CALLBACK
// Pabbly/Chatflow can POST message status updates here.
// =====================================================
async function pabblyCallback(req, res) {
  try {
    const expectedSecret = (process.env.PABBLY_CALLBACK_SECRET || "").trim();

    if (expectedSecret) {
      const providedSecret =
        req.get("x-pabbly-secret") ||
        req.body?.secret ||
        req.query?.secret ||
        "";

      if (providedSecret !== expectedSecret) {
        return res.status(401).json({
          success: false,
          message: "Invalid Pabbly callback secret",
        });
      }
    }

    const body = req.body || {};

    const referenceId =
      body.reference_id ||
      body.referenceId ||
      body.custom_id ||
      body.customId ||
      null;

    const providerMessageId =
      body.message_id ||
      body.messageId ||
      body.wamid ||
      body.provider_message_id ||
      body.providerMessageId ||
      null;

    const status =
      body.status || body.event || body.message_status || body.messageStatus;

    const error = body.error || body.error_message || body.errorMessage || null;

    const row = await whatsappService.recordPabblyCallback({
      referenceId,
      providerMessageId,
      status,
      error,
      payload: body,
    });

    // Always return 200 so Pabbly does not keep retrying an unmatched event.
    return res.status(200).json({
      success: true,
      matched: Boolean(row),
      followup_id: row?.id || null,
    });
  } catch (error) {
    console.error("Pabbly callback error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to process Pabbly callback",
    });
  }
}

// DELETE
async function deleteFollowUpTemplate(req, res) {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Template id is required",
      });
    }

    const result = await whatsappService.deleteFollowUpTemplate(id);

    return res.status(200).json(result);
  } catch (error) {
    console.error("Error deleting follow-up template:", error);

    if (error.message === "Template not found") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to delete template",
    });
  }
}

module.exports = {
  getWhatsAppQR,
  logoutWhatsApp,
  sendMessage,
  sharePdfDirectly,
  streamPabblyFile,
  pabblyCallback,

  createFollowUpTemplate,
  fetchAllFollowUpTemplates,
  fetchFollowUpTemplateById,
  updateFollowUpTemplate,
  deleteFollowUpTemplate,
};
