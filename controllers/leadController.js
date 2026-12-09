const leadService = require("../services/leadService");

async function updateLeadFlags(req, res) {
  try {
    const { id } = req.params;
    const { estimation_sent, site_visited } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Lead id is required",
      });
    }

    // At least one flag must be provided
    const hasEstimation =
      typeof estimation_sent === "boolean" ? estimation_sent : undefined;
    const hasSiteVisited =
      typeof site_visited === "boolean" ? site_visited : undefined;

    if (hasEstimation === undefined && hasSiteVisited === undefined) {
      return res.status(400).json({
        success: false,
        message:
          "Provide at least one boolean flag: estimation_sent or site_visited",
      });
    }

    const result = await leadService.toggleLeadFlag(id, {
      estimation_sent: hasEstimation,
      site_visited: hasSiteVisited,
    });

    if (!result.success) {
      return res.status(404).json(result);
    }

    return res.status(200).json({
      success: true,
      message: "Lead flags updated successfully",
      data: result.data,
    });
  } catch (error) {
    console.error("Error updating lead flags:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
}

async function addLead(req, res) {
  try {
    const {
      customer_name,
      contact_number,
      site_visit_date,
      source_id,
      address,
      notes,
      panel_wattage,
      number_of_panels,
      status,
      installation_type,
      lead_temperature,
      inverter_kw,
      number_of_inverters,
    } = req.body;

    if (!customer_name) {
      return res.status(400).json({ message: "Customer name is required" });
    }

    if (!contact_number) {
      return res.status(400).json({ message: "Contact number is required" });
    }

    if (!source_id) {
      return res.status(400).json({ message: "Source  is required" });
    }
    if (!address) {
      return res.status(400).json({ message: "Address  is required" });
    }

    const lead = await leadService.addLead({
      customer_name,
      contact_number,
      site_visit_date,
      source_id,
      address,
      notes,
      status,
      panel_wattage,
      number_of_panels,
      installation_type,
      lead_temperature,
      inverter_kw,
      number_of_inverters,
    });

    return res.status(201).json({
      success: true,
      data: lead,
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function addLeadBySource(req, res) {
  try {
    const {
      customer_name,
      contact_number,
      site_visit_date,
      address,
      notes,
      panel_wattage,
      number_of_panels,
      status,
      installation_type,
      lead_temperature,
      inverter_kw,
      number_of_inverters,
    } = req.body;

    const source_id = req.user.role_id;

    if (!customer_name) {
      return res.status(400).json({ message: "Customer name is required" });
    }

    if (!contact_number) {
      return res.status(400).json({ message: "Contact number is required" });
    }

    if (!source_id) {
      return res.status(400).json({ message: "Source  is required" });
    }
    if (!address) {
      return res.status(400).json({ message: "Address  is required" });
    }

    const lead = await leadService.addLead({
      customer_name,
      contact_number,
      site_visit_date,
      source_id,
      address,
      notes,
      status,
      panel_wattage,
      number_of_panels,
      installation_type,
      lead_temperature,
      inverter_kw,
      number_of_inverters,
    });

    return res.status(201).json({
      success: true,
      data: lead,
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function fetchPendingLeads(req, res) {
  try {
    const leads = await leadService.getPendingLeads();
    return res.status(200).json({
      success: true,
      data: leads,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function fetchLeadsByStatus(req, res) {
  try {
    const { status } = req.query;
    const allowedStatuses = ["pending", "converted", "delayed", "cancelled"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${allowedStatuses.join(", ")}`,
      });
    }

    const leads = await leadService.getLeadsByStatus(status);

    return res.status(200).json({
      success: true,
      data: leads,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function fetchPendingLeadsCount(req, res) {
  try {
    const count = await leadService.getPendingLeadsCount();

    return res.status(200).json({
      success: true,
      count: count,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function delayLead(req, res) {
  try {
    const { lead_id, next_visit_date, note } = req.body;

    if (!lead_id || !next_visit_date) {
      return res.status(400).json({
        success: false,
        message: "Lead ID and next follow-up date are required",
      });
    }

    const delay = await leadService.delayLeadTransaction({
      lead_id,
      next_visit_date,
      note,
    });

    return res.status(201).json({
      success: true,
      message: "Lead delayed successfully",
      data: delay,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function delayToPending(req, res) {
  try {
    const { lead_id } = req.body;
    if (!lead_id) {
      return res
        .status(400)
        .json({ success: false, message: "Lead ID is required" });
    }

    const result = await leadService.delayToPending(lead_id);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

async function convertToCustomer(req, res) {
  try {
    const { lead_id } = req.body;

    if (!lead_id) {
      return res.status(400).json({
        success: false,
        message: "lead_id is required",
      });
    }

    const customer = await leadService.convertToCustomer(lead_id);

    return res.status(200).json({
      success: true,
      message: "Lead converted to customer successfully",
      data: customer,
    });
  } catch (error) {
    console.error("Error converting lead:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
}

async function cancelLead(req, res) {
  try {
    const { lead_id, reason } = req.body;

    if (!lead_id) {
      return res.status(400).json({
        success: false,
        message: "lead_id is required",
      });
    }

    const result = await leadService.cancelLead({ lead_id, reason });

    return res.status(200).json({
      success: true,
      message: "Lead cancelled successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
}

async function updateLead(req, res) {
  try {
    const { id } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "id is required",
      });
    }

    const lead = await leadService.updateLead(req.body);

    return res.status(200).json({
      success: true,
      message: "Lead updated successfully",
      data: lead,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
}

// controllers/leadController.js

async function fetchLeadById(req, res) {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Lead id is required",
      });
    }

    const result = await leadService.getLeadById(id);

    if (!result.success) {
      return res.status(404).json(result);
    }

    return res.status(200).json(result);
  } catch (error) {
    console.error("Error fetching lead by id:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch lead",
    });
  }
}

async function fetchLeadsBySource(req, res) {
  try {
    const source_id = req.user.role_id;
    const { status } = req.query;

    if (!source_id) {
      return res.status(400).json({
        message: "source_id is required",
      });
    }

    const leads = await leadService.getLeadsBySource(source_id, status);

    return res.status(200).json({
      success: true,
      data: leads,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
}

async function updateLeadVisitDate(req, res) {
  try {
    const { id, date } = req.body;

    if (!id || !date) {
      return res.status(400).json({
        success: false,
        message: "id and date are required",
      });
    }

    const result = await leadService.updateLeadVisitDate(id, date);

    if (!result.success) {
      return res.status(404).json(result);
    }

    return res.status(200).json({
      success: true,
      message: "Lead visit date updated successfully",
      data: result.data,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
}

async function pendingCounts(req, res) {
  try {
    const counts = await leadService.getPendingCounts();
    res.status(200).json({
      success: true,
      data: counts,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch pending counts",
      error: error.message,
    });
  }
}

async function deleteLeadById(req, res) {
  try {
    const { id } = req.params;

    const deletedCount = await leadService.deleteLeadById(id);

    if (deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Lead deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete lead",
      error: error.message,
    });
  }
}

async function getLeadAnalytics(req, res) {
  try {
    let { months, startDate, endDate } = req.body;

    // 🔹 default = 1 month
    if (!months && !startDate && !endDate) {
      months = 1;
    }

    const result = await leadService.getLeadAnalytics({
      months,
      startDate,
      endDate,
    });

    return res.status(200).json({
      success: true,
      message: "Lead analytics fetched successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Something went wrong",
    });
  }
}

async function getCustomerReport(req, res) {
  try {
    let { startDate, endDate } = req.body;

    // 🔹 default = current month
    if (!startDate && !endDate) {
      const now = new Date();

      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      endDate = new Date();
    }

    const result = await leadService.getCustomerReport({
      startDate,
      endDate,
    });

    return res.status(200).json({
      success: true,
      message: "Stage 9 completed customers fetched successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Something went wrong",
    });
  }
}

async function getPendingStageCapacity(req, res) {
  try {
    const result = await leadService.getPendingStageCapacity();

    return res.status(200).json({
      success: true,
      message: "Pending stage capacity fetched successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Something went wrong",
    });
  }
}

async function updateCustomerBio(req, res) {
  try {
    const { leadId } = req.params;
    console.log(leadId + "      dlkjflksjflkdjflkdsjlk fsdjlk ekj lkwej ");
    const {
      registration_id,
      customer_name,
      contact_number,
      source_id,
      address,
      installation_type,
      // panel_wattage,
      // number_of_panels,
      // inverter_capacity,
    } = req.body;

    if (!leadId) {
      return res.status(400).json({
        success: false,
        message: "Lead id is required",
      });
    }

    if (!registration_id) {
      return res.status(400).json({
        success: false,
        message: "Registration id is required",
      });
    }
    console.log(
      leadId,
      registration_id,

      customer_name,
      contact_number,
      source_id,
      address,
      installation_type,

      // panel_wattage,
      // number_of_panels,

      // inverter_capacity,
    );

    const lead = await leadService.updateLeadAndFileGeneration({
      lead_id: leadId,
      registration_id,

      customer_name,
      contact_number,
      source_id,
      address,
      installation_type,

      // panel_wattage,
      // number_of_panels,

      // inverter_kw: inverter_capacity,
    });

    return res.status(200).json({
      success: true,
      message: "Customer bio updated successfully",
      data: lead,
    });
  } catch (error) {
    console.error("Error updating customer bio:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to update customer bio",
    });
  }
}
async function updateLeadTemp(req, res) {
  try {
    const { leadId } = req.params;
    const { temp } = req.body;
    const result = await leadService.updateLeadTemp(leadId, temp);

    return res.status(200).json({
      success: true,
      message: "Lead temperature updated successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Something went wrong",
    });
  }
}

async function updateNote(req, res) {
  try {
    const { leadId } = req.params;
    const { note } = req.body;

    const result = await leadService.updateNote(leadId, note);

    return res.status(200).json({
      success: true,
      message: "Lead note updated successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Something went wrong",
    });
  }
}

module.exports = {
  addLead,
  fetchPendingLeads,
  fetchLeadsByStatus,
  fetchPendingLeadsCount,
  delayLead,
  delayToPending,
  convertToCustomer,
  cancelLead,
  updateLead,
  fetchLeadById,
  fetchLeadsBySource,
  addLeadBySource,
  updateLeadVisitDate,
  pendingCounts,
  deleteLeadById,
  getLeadAnalytics,
  getCustomerReport,
  getPendingStageCapacity,
  updateCustomerBio,
  updateLeadFlags,
  updateLeadTemp,
  updateNote,
};
