const express = require("express");
const multer = require("multer");
const {
  getWhatsAppQR,
  logoutWhatsApp,
  sendMessage,
  sharePdfDirectly,
  streamPabblyFile,
  pabblyCallback,

  // follow-up templates
  createFollowUpTemplate,
  fetchAllFollowUpTemplates,
  fetchFollowUpTemplateById,
  updateFollowUpTemplate,
  deleteFollowUpTemplate,
} = require("../controllers/whatsappController");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// =====================================================
// WHATSAPP
// =====================================================
router.get("/status", getWhatsAppQR);
router.post("/logout", logoutWhatsApp);
router.post("/send", sendMessage);
router.post("/share-pdf", upload.single("pdf"), sharePdfDirectly);

// Public download proxy for PDFs sent to Pabbly (token-protected)
// The optional file name makes the URL end in ".pdf", which some providers
// require when validating the media link.
router.get("/files/:fileId", streamPabblyFile);
router.head("/files/:fileId", streamPabblyFile);
router.get("/files/:fileId/:fileName", streamPabblyFile);
router.head("/files/:fileId/:fileName", streamPabblyFile);

// Pabbly/Chatflow delivery status callbacks
router.post("/pabbly/callback", pabblyCallback);

// =====================================================
// FOLLOW-UP TEMPLATES
// =====================================================
router.get("/templates/fetchAll", fetchAllFollowUpTemplates);
router.get("/templates/:id", fetchFollowUpTemplateById);
router.post("/templates/add", createFollowUpTemplate);
router.put("/templates/update/:id", updateFollowUpTemplate);
router.delete("/templates/delete/:id", deleteFollowUpTemplate);

module.exports = router;
