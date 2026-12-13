const sequelize = require("../config/db");
const { Op } = require("sequelize");
const { Lead } = require("../models/leadModel");
const { LeadDelay } = require("../models/leadDelayModel");
const { Customer } = require("../models/customerModel");
const { Stage } = require("../models/stegeModel");
const { CustomerStage } = require("../models/customerStageModel");
const { LeadCancellation } = require("../models/leadCancellationModel");
const { Source } = require("../models/sourceModel");
const { Page } = require("../models/pageModel");
const { Permission } = require("../models/permissionModel");
const { KitReady } = require("../models/kitReadyModel");
const { Fabrication } = require("../models/fabricationModel");
const { Wiring } = require("../models/wiringModel");
const { CustomerRegistration } = require("../models/customerRegistrationModel");
const { Dispatch } = require("../models/dispatchModel");
const { Loan } = require("../models/loanModel");
const { FinalStage } = require("../models/finalStageModel");
const { FileGeneration } = require("../models/fileGenerationModel");

async function toggleLeadFlag(id, flags) {
  try {
    if (!id) {
      throw new Error("Lead id is required");
    }

    // Only allow these two fields — never spread user input blindly.
    const updates = {};

    if (typeof flags.estimation_sent === "boolean") {
      updates.estimation_sent = flags.estimation_sent;
    }
    if (typeof flags.site_visited === "boolean") {
      updates.site_visited = flags.site_visited;
    }

    if (Object.keys(updates).length === 0) {
      throw new Error(
        "Provide at least one boolean: estimation_sent or site_visited",
      );
    }

    updates.updated_at = new Date();

    const [updatedRows] = await Lead.update(updates, { where: { id } });

    if (updatedRows === 0) {
      return { success: false, message: "Lead not found" };
    }

    const lead = await Lead.findByPk(id, {
      attributes: ["id", "estimation_sent", "site_visited", "updated_at"],
    });

    return {
      success: true,
      data: {
        id: lead.id,
        estimation_sent: lead.estimation_sent,
        site_visited: lead.site_visited,
        updated_at: lead.updated_at,
      },
    };
  } catch (error) {
    console.error("Error toggling lead flag:", error);
    return { success: false, message: error.message };
  }
}

async function addLead(data) {
  try {
    const total_capacity =
      data.panel_wattage && data.number_of_panels
        ? data.panel_wattage * data.number_of_panels
        : null;

    const lead = await Lead.create({
      customer_name: data.customer_name,
      contact_number: data.contact_number,
      site_visit_date: data.site_visit_date,
      source_id: data.source_id,
      address: data.address,
      notes: data.notes,
      status: data.status,
      installation_type: data.installation_type,
      lead_temperature: data.lead_temperature || "warm",
      panel_wattage: data.panel_wattage,
      number_of_panels: data.number_of_panels,
      inverter_kw: data.inverter_kw,
      number_of_inverters: data.number_of_inverters,
    });

    return lead;
  } catch (error) {
    throw error;
  }
}

async function getPendingLeads() {
  try {
    const leads = await Lead.findAll({
      where: {
        status: "pending",
      },
      order: [["created_at", "DESC"]], // optional: latest first
    });

    return leads;
  } catch (error) {
    throw error;
  }
}

async function getLeadsByStatus(status) {
  try {
    const leads = await Lead.findAll({
      where: { status },
      order: [["created_at", "DESC"]], // optional: newest first
    });
    return leads;
  } catch (error) {
    throw error;
  }
}

async function getLeadsBySource(source_id, status) {
  try {
    const leads = await Lead.findAll({
      where: {
        source_id,
        status,
      },
      order: [["created_at", "DESC"]],
    });

    return leads;
  } catch (error) {
    throw error;
  }
}

async function getPendingLeadsCount() {
  try {
    const count = await Lead.count({
      where: {
        status: "pending",
      },
    });

    return count;
  } catch (error) {
    throw error;
  }
}

async function delayLeadTransaction({ lead_id, next_visit_date, note }) {
  const t = await sequelize.transaction();

  try {
    let delay = await LeadDelay.findOne({ where: { lead_id }, transaction: t });

    if (delay) {
      delay.next_visit_date = next_visit_date;
      delay.note = note;
      await delay.save({ transaction: t });
    } else {
      delay = await LeadDelay.create(
        { lead_id, next_visit_date, note },
        { transaction: t },
      );
    }

    const [updatedRows] = await Lead.update(
      { status: "delayed", site_visit_date: next_visit_date },
      { where: { id: lead_id }, transaction: t },
    );

    if (updatedRows === 0) {
      throw new Error("Lead not found or update failed");
    }

    await t.commit();
    return delay;
  } catch (error) {
    await t.rollback();
    throw error;
  }
}

async function delayToPending(lead_id) {
  const t = await sequelize.transaction();

  try {
    const [updatedRows] = await Lead.update(
      { status: "pending" },
      {
        where: {
          id: lead_id,
          status: {
            [Op.in]: ["delayed", "cancelled"],
          },
        },
        transaction: t,
      },
    );

    if (updatedRows === 0) {
      throw new Error("Lead not found or not in delayed status");
    }

    await LeadDelay.destroy({ where: { lead_id }, transaction: t });
    await LeadCancellation.destroy({ where: { lead_id }, transaction: t });

    await t.commit();
    return { success: true, message: "Lead converted to pending" };
  } catch (error) {
    await t.rollback();
    throw error;
  }
}
async function convertToCustomer(lead_id) {
  const t = await sequelize.transaction();

  try {
    const lead = await Lead.findByPk(lead_id, { transaction: t });
    if (!lead) {
      throw new Error("Lead not found");
    }

    await lead.update(
      { status: "converted", updated_at: new Date() },
      { transaction: t },
    );

    const customer = await Customer.create(
      { lead_id: lead.id },
      { transaction: t },
    );

    const stages = await Stage.findAll({
      order: [["default_order", "ASC"]],
      transaction: t,
    });

    const customerStagesData = stages.map((stage, index) => ({
      customer_id: customer.id,
      stage_id: stage.id,
      status: index === 0 ? "pending" : "not_used",
      started_at: new Date(),
    }));

    await CustomerStage.bulkCreate(customerStagesData, { transaction: t });

    // ✅ Fetch all pages
    const pages = await Page.findAll({
      attributes: ["id"],
      transaction: t,
    });

    // ✅ Insert permissions with source_id from lead
    const permissionsData = pages.map((page) => ({
      source_id: lead.source_id, // 🔥 important line
      customer_id: customer.id,
      page_id: page.id,
      is_permitted: false,
    }));

    await Permission.bulkCreate(permissionsData, { transaction: t });

    await t.commit();

    return customer;
  } catch (error) {
    await t.rollback();
    throw error;
  }
}

async function cancelLead({ lead_id, reason }) {
  const t = await sequelize.transaction();

  try {
    const lead = await Lead.findByPk(lead_id, { transaction: t });
    if (!lead) throw new Error("Lead not found");

    await Lead.update(
      { status: "cancelled" },
      { where: { id: lead_id }, transaction: t },
    );

    const cancellation = await LeadCancellation.create(
      { lead_id, reason },
      { transaction: t },
    );

    await t.commit();
    return cancellation;
  } catch (error) {
    await t.rollback();
    throw error;
  }
}

async function updateLead({ id, ...updateData }) {
  try {
    const [updatedRows] = await Lead.update(updateData, {
      where: { id },
    });

    if (updatedRows === 0) {
      throw new Error("Lead not found or no changes made");
    }

    const lead = await Lead.findByPk(id);
    return lead;
  } catch (error) {
    throw error;
  }
}

async function getLeadById(id) {
  try {
    if (!id) {
      throw new Error("Lead id is required");
    }

    const lead = await Lead.findByPk(id, {
      include: [
        {
          model: Source,
          as: "source", // make sure alias matches your association
          attributes: ["id", "name"],
        },
      ],
    });

    if (!lead) {
      return {
        success: false,
        message: "Lead not found",
      };
    }

    // 🔹 Format response
    const result = {
      id: lead.id,
      customer_name: lead.customer_name,
      contact_number: lead.contact_number,
      address: lead.address,
      site_visit_date: lead.site_visit_date,
      status: lead.status,
      installation_type: lead.installation_type,
      lead_temperature: lead.lead_temperature,
      panel_wattage: lead.panel_wattage,
      number_of_panels: lead.number_of_panels,
      number_of_inverters: lead.number_of_inverters,
      total_capacity: lead.total_capacity,
      estimation_sent: lead.estimation_sent,
      loan_required: lead.loan_required,
      site_visited: lead.site_visited,
      inverter_capacity: lead.inverter_capacity,
      source: lead.source?.name || null,
      source_id: lead.source?.id || null,
      notes: lead.notes,
      created_at: lead.created_at,
    };

    return {
      success: true,
      data: result,
    };
  } catch (error) {
    console.error("Error fetching lead by id:", error);
    return { success: false, message: error.message };
  }
}

async function deleteLeadById(id) {
  try {
    if (!id) {
      throw new Error("Lead id is required");
    }

    const deletedCount = await Lead.destroy({
      where: { id },
    });

    return deletedCount; // just return number of deleted rows
  } catch (error) {
    console.error("Error deleting lead:", error);
    throw error;
  }
}

async function updateLeadVisitDate(id, date) {
  try {
    if (!id || !date) {
      throw new Error("Lead id and date are required");
    }

    // 🔎 validate date
    const parsedDate = new Date(date);
    if (isNaN(parsedDate)) {
      throw new Error("Invalid date format");
    }

    // 🔎 find lead
    const lead = await Lead.findByPk(id);

    if (!lead) {
      return {
        success: false,
        message: "Lead not found",
      };
    }

    // ✅ update
    lead.site_visit_date = parsedDate;
    await lead.save();

    // 🔹 formatted response
    const result = {
      id: lead.id,
      site_visit_date: lead.site_visit_date,
    };

    return {
      success: true,
      data: result,
    };
  } catch (error) {
    console.error("Error updating lead visit date:", error);
    return {
      success: false,
      message: error.message,
    };
  }
}

async function getPendingCounts() {
  try {
    const pendingLeads = await Lead.count({ where: { status: "pending" } });
    const activeCustomers = await Customer.count({
      where: { status: "pending" },
    });
    const kitPending = await KitReady.count({ where: { status: "pending" } });
    const loanPending = await Loan.count({ where: { status: "pending" } });
    const fabPending = await Fabrication.count({
      where: { status: "pending" },
    });
    const wiringPending = await Wiring.count({ where: { status: "pending" } });
    const registrationPending = await CustomerRegistration.count({
      where: { status: "pending" },
    });
    const dispatchPending = await Dispatch.count({
      where: { status: "pending" },
    });
    const fileApprovalPending = await FinalStage.count({
      where: { file_approved: false },
    });
    const fileUploadPending = await FinalStage.count({
      where: { file_uploaded: false },
    });
    const inspectionPending = await FinalStage.count({
      where: { inspection: false },
    });
    const redeemPending = await FinalStage.count({
      where: { redeem: false },
    });
    const disbursalPending = await FinalStage.count({
      where: { disbursal: false },
    });

    return {
      pending_leads: pendingLeads,
      active_customers: activeCustomers,
      registration_pending: registrationPending,
      loan_pending: loanPending,
      kit_pending: kitPending,
      dispatch_pending: dispatchPending,
      fab_pending: fabPending,
      wiring_pending: wiringPending,
      file_appr_pending: fileApprovalPending,
      file_upload_pending: fileUploadPending,
      inspection_pending: inspectionPending,
      redeem_pending: redeemPending,
      disbursal_pending: disbursalPending,
    };
  } catch (error) {
    console.error("Error fetching pending counts:", error);
    throw error;
  }
}

async function getLeadAnalytics({ months, startDate, endDate }) {
  try {
    let start;
    let end;

    // 🔹 case 1: last N months
    if (months) {
      end = new Date();
      start = new Date();
      start.setMonth(start.getMonth() - months + 1);
      start.setDate(1);
    }

    // 🔹 case 2: custom range
    if (startDate && endDate) {
      start = new Date(startDate);
      end = new Date(endDate);
    }

    // fallback
    if (!start || !end) {
      end = new Date();
      start = new Date();
      start.setMonth(start.getMonth() - 5);
      start.setDate(1);
    }

    const query = `
      SELECT 
        TO_CHAR(months.month, 'Mon YYYY') as month,

        COUNT(DISTINCT l.id) FILTER (
          WHERE date_trunc('month', l.created_at) = months.month
        ) as total_leads,

        COUNT(DISTINCT l.id) FILTER (
          WHERE l.status = 'converted'
          AND date_trunc('month', l.updated_at) = months.month
        ) as converted_customers,

        COUNT(DISTINCT c.id) FILTER (
          WHERE cs.stage_id = 9
          AND cs.status = 'done'
          AND date_trunc('month', cs.completed_at) = months.month
        ) as stage_9_done

      FROM generate_series(
        date_trunc('month', :startDate::date),
        date_trunc('month', :endDate::date),
        INTERVAL '1 month'
      ) as months(month)

      LEFT JOIN leads l
        ON date_trunc('month', l.created_at) = months.month
        OR date_trunc('month', l.updated_at) = months.month

      LEFT JOIN customers c
        ON c.lead_id = l.id

      LEFT JOIN customer_stages cs
        ON cs.customer_id = c.id

      GROUP BY months.month
      ORDER BY months.month;
    `;

    const result = await sequelize.query(query, {
      replacements: {
        startDate: start,
        endDate: end,
      },
      type: sequelize.QueryTypes.SELECT,
    });

    return result;
  } catch (error) {
    throw error;
  }
}

async function getCustomerReport({ startDate, endDate }) {
  try {
    let start;
    let end;

    // 🔹 default = current month
    if (!startDate && !endDate) {
      start = new Date();
      start.setDate(1);

      end = new Date();
    }

    // 🔹 custom range
    if (startDate && endDate) {
      start = new Date(startDate);
      end = new Date(endDate);
    }

    const query = `
      SELECT 
        TO_CHAR(date_trunc('month', cs.completed_at), 'Mon YYYY') as month,

        l.customer_name,
        l.address,
        l.panel_wattage,
        l.number_of_panels,
        l.total_capacity,

        s.name as source_name

      FROM customer_stages cs

      INNER JOIN customers c
        ON c.id = cs.customer_id

      INNER JOIN leads l
        ON l.id = c.lead_id

      LEFT JOIN lead_sources s
        ON s.id = l.source_id

      WHERE cs.stage_id = 9
        AND cs.status = 'done'
        AND cs.completed_at BETWEEN :startDate AND :endDate

      ORDER BY cs.completed_at ASC;
    `;

    const result = await sequelize.query(query, {
      replacements: {
        startDate: start,
        endDate: end,
      },
      type: sequelize.QueryTypes.SELECT,
    });

    return result;
  } catch (error) {
    throw error;
  }
}

async function getPendingStageCapacity() {
  try {
    const query = `
      -- 1. Leads
      SELECT
        1 AS stage_id,
        'Leads' AS stage_name,
        COUNT(*) AS pending_count,
        COALESCE(SUM(total_capacity), 0) AS pending_capacity_kw,
        '/leads' AS url
      FROM leads
      WHERE status = 'pending'

      UNION ALL

      -- 2. Customers
      SELECT
        2,
        'Customers',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/customers'
      FROM customers c
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.status = 'pending'

      UNION ALL

      -- 3. Name Change
      SELECT
        3,
        'Name Change',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/customers'
      FROM customers c
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.name_change = 'required'

      UNION ALL

      -- 4. Document Collection
      SELECT
        4,
        'Document Collection',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/customers'
      FROM customers c
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.status = 'pending'
        AND c.name_change = 'unchanged'

      UNION ALL

      -- 5. Registration
      SELECT
        5,
        'Registration',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/registration'
      FROM customer_registration cr
      LEFT JOIN customers c ON c.id = cr.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE cr.status = 'pending'

      UNION ALL

      -- 6. Loan
      SELECT
        6,
        'Loan',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/kitready'
      FROM kit_ready kr
      LEFT JOIN customers c ON c.id = kr.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE kr.loan_status = 'pending'

      UNION ALL

      -- 7. Kit Ready
      SELECT
        7,
        'Kit Ready',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/kitready'
      FROM kit_ready kr
      LEFT JOIN customers c ON c.id = kr.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE kr.status = 'pending'

      UNION ALL

      -- 8. Dispatch
      SELECT
        8,
        'Dispatch',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/dispatch'
      FROM dispatch d
      LEFT JOIN customers c ON c.id = d.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE d.status = 'pending'

      UNION ALL

      -- 9. Fabrication
      SELECT
        9,
        'Fabrication',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/fabrication'
      FROM fabrication f
      LEFT JOIN customers c ON c.id = f.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE f.status = 'pending'

      UNION ALL

      -- 10. Wiring
      SELECT
        10,
        'Wiring',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/wiring'
      FROM wiring w
      LEFT JOIN customers c ON c.id = w.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE w.status = 'pending'

      UNION ALL

      -- 11. File Approval
      SELECT
        11,
        'File Approval',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/finalstage'
      FROM final_stage fs
      LEFT JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE fs.file_approved = false

      UNION ALL

      -- 12. File Upload
      SELECT
        12,
        'File Upload',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/finalstage'
      FROM final_stage fs
      LEFT JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE fs.file_uploaded = false

      UNION ALL

      -- 13. Inspection
      SELECT
        13,
        'Inspection',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/finalstage'
      FROM final_stage fs
      LEFT JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE fs.inspection = false

      UNION ALL

      -- 14. Redeem
      SELECT
        14,
        'Redeem',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/finalstage'
      FROM final_stage fs
      LEFT JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE fs.redeem = false

      UNION ALL

      -- 15. Disbursal
      SELECT
        15,
        'Disbursal',
        COUNT(*),
        COALESCE(SUM(l.total_capacity), 0),
        '/finalstage'
      FROM final_stage fs
      LEFT JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN leads l ON l.id = c.lead_id
      WHERE fs.disbursal = false

      ORDER BY stage_id ASC;
    `;

    const result = await sequelize.query(query, {
      type: sequelize.QueryTypes.SELECT,
    });

    return result.map((item) => ({
      stage_id: Number(item.stage_id),
      stage_name: item.stage_name,
      pending_count: Number(item.pending_count),
      pending_capacity_kw: Number(item.pending_capacity_kw),
      url: item.url,
    }));
  } catch (error) {
    console.error("Error fetching pending capacity:", error);
    throw error;
  }
}

async function updateLeadAndFileGeneration({
  lead_id,
  registration_id,

  customer_name,
  contact_number,
  source_id,
  address,
  installation_type,

  panel_wattage,
  number_of_panels,

  inverter_kw,
}) {
  const t = await sequelize.transaction();

  try {
    const lead = await Lead.findByPk(lead_id, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!lead) {
      throw new Error("Lead not found");
    }

    await lead.update(
      {
        customer_name,
        contact_number,
        source_id,
        address,
        installation_type,
        // panel_wattage,
        // number_of_panels,
        // inverter_kw,
        updated_at: new Date(),
      },
      {
        transaction: t,
      },
    );

    // -----------------------------------
    // 3. Find File Generation
    // -----------------------------------
    const fileGeneration = await FileGeneration.findOne({
      where: {
        registration_id,
      },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (fileGeneration) {
      const panelCapacity =
        panel_wattage !== undefined && panel_wattage !== null
          ? panel_wattage
          : null;
      const panelQuantity =
        number_of_panels !== undefined && number_of_panels !== null
          ? number_of_panels
          : null;
      const inverterCapacity =
        inverter_kw !== undefined && inverter_kw !== null ? inverter_kw : null;
      await fileGeneration.update(
        {
          beneficiary_name: customer_name,
          consumer_contact: contact_number,
          panel_capacity: panelCapacity,
          panel_quantity: panelQuantity,
          inverter_capacity: inverterCapacity,
        },
        { transaction: t },
      );
    }

    // -----------------------------------
    // 6. Commit
    // -----------------------------------
    await t.commit();

    return {
      success: true,
      message: "Lead and file generation data updated successfully",
      lead,
      fileGeneration,
    };
  } catch (error) {
    // -----------------------------------
    // 7. Rollback
    // -----------------------------------
    await t.rollback();
    throw error;
  }
}
async function updateLeadTemp(leadId, temp) {
  try {
    const ALLOWED_TEMP = ["hot", "warm", "cold"];

    if (!ALLOWED_TEMP.includes(temp)) {
      throw new Error("Invalid lead temperature. Allowed: hot, warm, cold");
    }

    const [updated] = await Lead.update(
      { lead_temperature: temp },
      { where: { id: leadId } },
    );

    if (!updated) {
      throw new Error("Lead not found");
    }

    return {
      leadId,
      lead_temperature: temp,
    };
  } catch (error) {
    throw error;
  }
}

async function updateNote(leadId, note) {
  try {
    if (typeof note !== "string" || !note.trim()) {
      throw new Error("Note cannot be empty");
    }

    const [updated] = await Lead.update(
      { notes: note.trim() },
      { where: { id: leadId } },
    );

    if (!updated) {
      throw new Error("Lead not found");
    }

    return {
      leadId,
      note: note.trim(),
    };
  } catch (error) {
    throw error;
  }
}

module.exports = {
  addLead,
  getPendingLeads,
  getLeadsByStatus,
  getPendingLeadsCount,
  delayLeadTransaction,
  delayToPending,
  convertToCustomer,
  cancelLead,
  updateLead,
  getLeadById,
  getLeadsBySource,
  updateLeadVisitDate,
  getPendingCounts,
  deleteLeadById,
  getLeadAnalytics,
  getCustomerReport,
  getPendingStageCapacity,
  updateLeadAndFileGeneration,
  toggleLeadFlag,
  updateLeadTemp,
  updateNote,
};
