const leadController = require("../controllers/leadController");
const express = require("express");
const middleware = require("../middlewares/authMiddleware");
const router = express.Router();

router.post(
  "/addLead",
  middleware.authMiddleware(["admin"]),
  leadController.addLead,
);
router.post(
  "/addLeadBySource",
  middleware.authMiddleware(["source"]),
  leadController.addLeadBySource,
);
router.get(
  "/fetchPendingLeads",
  middleware.authMiddleware(["admin"]),
  leadController.fetchPendingLeads,
);
router.get(
  "/fetchLeadsByStatus",
  middleware.authMiddleware(["admin"]),
  leadController.fetchLeadsByStatus,
);
router.get(
  "/fetchLeadsBySource",
  middleware.authMiddleware(["source"]),
  leadController.fetchLeadsBySource,
);
router.get(
  "/fetchPendingLeadsCount",
  middleware.authMiddleware(["admin"]),
  leadController.fetchPendingLeadsCount,
);
router.post(
  "/delayLead",
  middleware.authMiddleware(["admin"]),
  leadController.delayLead,
);
router.post(
  "/delayToPending",
  middleware.authMiddleware(["admin"]),
  leadController.delayToPending,
);
router.post(
  "/convertToCustomer",
  middleware.authMiddleware(["admin"]),
  leadController.convertToCustomer,
);
router.post(
  "/cancelLead",
  middleware.authMiddleware(["admin"]),
  leadController.cancelLead,
);
router.post(
  "/updateLead",
  middleware.authMiddleware(["admin"]),
  leadController.updateLead,
);

router.patch(
  "/updateLeadFlags/:id",
  middleware.authMiddleware(["admin"]),
  leadController.updateLeadFlags,
);

router.get(
  "/fetchLeadById/:id",
  middleware.authMiddleware(["admin", "source", "technician", "fabricator"]),
  leadController.fetchLeadById,
);
router.get(
  "/pendingCounts",
  middleware.authMiddleware(["admin"]),
  leadController.pendingCounts,
);

router.post(
  "/updateLeadVisitDate",
  middleware.authMiddleware(["source"]),
  leadController.updateLeadVisitDate,
);
router.delete(
  "/deleteLeadById/:id",
  middleware.authMiddleware(["admin"]),
  leadController.deleteLeadById,
);
router.post(
  "/getLeadAnalytics",
  middleware.authMiddleware(["admin"]),
  leadController.getLeadAnalytics,
);
router.post(
  "/getCustomerReport",
  middleware.authMiddleware(["admin"]),
  leadController.getCustomerReport,
);
router.get(
  "/getPendingStageCapacity",
  middleware.authMiddleware(["admin"]),
  leadController.getPendingStageCapacity,
);
router.put(
  "/updateCustomerBio/:leadId",
  middleware.authMiddleware(["admin"]),
  leadController.updateCustomerBio,
);

router.put(
  "/updateLeadTemp/:leadId",
  middleware.authMiddleware(["admin"]),
  leadController.updateLeadTemp,
);
module.exports = router;
