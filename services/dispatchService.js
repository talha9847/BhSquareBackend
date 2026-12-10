const { Dispatch } = require("../models/dispatchModel");
const { Customer } = require("../models/customerModel");
const { Lead } = require("../models/leadModel");
const { CustomerStage } = require("../models/customerStageModel");
const sequelize = require("../config/db");
const { Fabricator } = require("../models/fabricatorModel");
const { Fabrication } = require("../models/fabricationModel");
const { Wiring } = require("../models/wiringModel");
const { Inventory } = require("../models/inventoryModel");
const { Car } = require("../models/carModel");
const { Driver } = require("../models/driverModel");
const { KitItems } = require("../models/kitItemsModels");
const { FabricatorCommission } = require("../models/fabricatorCommissionModel");
const { CustomerRegistration } = require("../models/customerRegistrationModel");
const { FileGeneration } = require("../models/fileGenerationModel");

async function getAllDispatches() {
  try {
    const dispatches = await Dispatch.findAll({
      where: { status: "pending" },
      include: [
        {
          model: Customer,
          as: "customer",
          attributes: ["id", "lead_id"],
          include: [
            {
              model: Lead,
              as: "lead",
              attributes: [
                "id",
                "customer_name",
                "address",
                "contact_number",
                "notes",
                "installation_type",
              ],
            },
            {
              model: CustomerRegistration,
              as: "registration",
              attributes: ["id", "customer_id"],
              include: [
                {
                  model: FileGeneration,
                  as: "file_generation",
                  attributes: ["id", "cs_no"],
                },
              ],
            },
          ],
        },
        {
          model: Driver,
          as: "driver",
          attributes: ["name"],
        },
        {
          model: Car,
          as: "car",
          attributes: ["name", "number"],
        },
      ],
      order: [["created_at", "DESC"]],
    });

    const result = dispatches.map((d) => ({
      id: d.id,
      customer_id: d.customer_id,

      driver_id: d.driver_id || null,
      car_id: d.car_id || null,
      notes: d.customer?.lead?.notes || null,
      lead_id: d.customer?.lead?.id || null,
      customer_name: d.customer?.lead?.customer_name || null,
      address: d.customer?.lead?.address || null,
      contact: d.customer?.lead?.contact_number || null,

      // CS Number
      cs_no: d.customer?.registration?.file_generation?.cs_no || null,

      driver_name: d.driver?.name || null,
      vehicle: d.car ? `${d.car.name} (${d.car.number})` : null,

      status: d.status || null,

      date: d.created_at
        ? new Date(d.created_at).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : null,
    }));

    return result;
  } catch (error) {
    console.error("Error fetching dispatches:", error);
    throw error;
  }
}

async function updateDispatchByCustomerId({
  customer_id,
  driver_id,
  car_id,
  status,
  date,
}) {
  const t = await sequelize.transaction();

  try {
    // 1. Find dispatch by customer_id
    const dispatch = await Dispatch.findOne({
      where: { customer_id },
      transaction: t,
    });

    if (!dispatch) {
      throw new Error("Dispatch not found");
    }

    // 2. Update dispatch fields
    dispatch.driver_id = driver_id ?? dispatch.driver_id;
    dispatch.car_id = car_id ?? dispatch.car_id;
    dispatch.status = status ?? dispatch.status;
    dispatch.date = date ?? dispatch.date;

    await dispatch.save({ transaction: t });

    // 3. Update stage 7 → done
    await CustomerStage.update(
      { status: "done", completed_at: new Date() },
      {
        where: {
          customer_id,
          stage_id: 7,
        },
        transaction: t,
      },
    );

    // 4. Update stage 8 → pending
    await CustomerStage.update(
      { status: "pending", started_at: new Date() },
      {
        where: {
          customer_id,
          stage_id: 8,
        },
        transaction: t,
      },
    );

    const [fabrication, created] = await Fabrication.findOrCreate({
      where: { customer_id },
      defaults: { customer_id, status: "pending" },
      transaction: t,
    });

    if (!created) {
    }

    // Commit transaction
    await t.commit();

    return {
      message: "Dispatch & stages updated successfully",
      data: dispatch,
    };
  } catch (error) {
    await t.rollback();
    console.error("Error updating dispatch:", error);
    throw error;
  }
}

async function getAllFabricators() {
  try {
    const fabricators = await Fabricator.findAll({
      order: [["created_at", "DESC"]],
    });
    return fabricators;
  } catch (error) {
    console.error("Error fetching fabricators:", error);
    throw error;
  }
}
//commission_rate
async function addFabricator({ name, commission_rate }) {
  try {
    const [fabricator, created] = await Fabricator.findOrCreate({
      where: { name },
      defaults: { name, commission_rate },
    });

    if (!created) {
      console.log("Fabricator already exists:", name);
    }

    return fabricator;
  } catch (error) {
    console.error("Error creating fabricator:", error);
    throw error;
  }
}

async function updateFabricator(id, { name, commission_rate }) {
  const t = await sequelize.transaction();
  try {
    const fabricator = await Fabricator.findByPk(id, { transaction: t });
    if (!fabricator) {
      throw new Error("Fabricator not found");
    }

    fabricator.name = name ?? fabricator.name;
    fabricator.commission_rate = commission_rate ?? fabricator.commission_rate;

    await fabricator.save({ transaction: t });
    await t.commit();

    return fabricator;
  } catch (error) {
    await t.rollback();
    console.error("Error updating fabricator:", error);
    throw error;
  }
}

/**
 * Get all fabrication records with customer & fabricator info
 */
async function getAllFabrications() {
  try {
    const fabrications = await Fabrication.findAll({
      where: { status: "pending" },
      include: [
        {
          model: Customer,
          as: "customer",
          attributes: ["id", "lead_id"],
          include: [
            {
              model: Lead,
              as: "lead",
              attributes: [
                "id",
                "customer_name",
                "contact_number",
                "address",
                "notes",
                "installation_type",
              ],
            },
            {
              model: CustomerRegistration,
              as: "registration",
              attributes: ["id", "customer_id"],
              include: [
                {
                  model: FileGeneration,
                  as: "file_generation",
                  attributes: ["id", "cs_no"],
                },
              ],
            },
          ],
        },
        {
          model: Fabricator,
          as: "fabricator",
          attributes: ["id", "name"],
        },
      ],
      order: [["created_at", "DESC"]],
    });

    // Map to desired output
    const result = fabrications.map((f) => ({
      id: f.id,
      customer_id: f.customer_id,
      lead_id: f.customer.lead.id,
      notes: f.customer.lead.notes,
      customer_name: f.customer?.lead?.customer_name || null,
      contact_number: f.customer?.lead?.contact_number || null,
      address: f.customer?.lead?.address || null,
      fabricator_id: f.fabricator_id,
      date: f.date,
      fabricator_name: f.fabricator?.name || null,
      cs_no: f.customer?.registration?.file_generation?.cs_no || null,
      status: f.status,
      created_at: f.created_at,
      updated_at: f.updated_at,
    }));

    return result;
  } catch (error) {
    console.error("Error fetching fabrications:", error);
    throw error;
  }
}

async function getFabricationsByStatus(status) {
  try {
    if (!status) {
      throw new Error("status is required");
    }

    const validStatuses = ["pending", "done"];
    if (!validStatuses.includes(status)) {
      throw new Error("Invalid status. Must be pending or done");
    }

    const fabrications = await Fabrication.findAll({
      where: { status },

      include: [
        {
          model: Customer,
          as: "customer",
          attributes: ["id", "lead_id"],
          include: [
            {
              model: Lead,
              as: "lead",
              attributes: ["id", "customer_name", "contact_number", "address"],
            },
          ],
        },
        {
          model: Fabricator,
          as: "fabricator",
          attributes: ["id", "name"],
        },
      ],

      order: [["created_at", "DESC"]],
    });

    if (!fabrications || fabrications.length === 0) {
      return [];
    }

    // 🔹 format response
    return fabrications.map((f) => ({
      id: f.id,
      customer_id: f.customer_id,
      lead_id: f.customer?.lead?.id || null,
      customer_name: f.customer?.lead?.customer_name || null,
      contact_number: f.customer?.lead?.contact_number || null,
      address: f.customer?.lead?.address || null,
      fabricator_id: f.fabricator_id,
      fabricator_name: f.fabricator?.name || null,
      status: f.status,
      created_at: f.created_at,
      updated_at: f.updated_at,
    }));
  } catch (error) {
    throw error;
  }
}

async function updateFabricationByCustomerId({ customer_id }) {
  const t = await sequelize.transaction();

  try {
    const fabrication = await Fabrication.findOne({
      where: { customer_id },
      transaction: t,
    });

    if (!fabrication) {
      throw new Error("Fabrication record not found for this customer");
    }

    // ✅ check fabricator assigned
    if (!fabrication.fabricator_id) {
      throw new Error("Assign Fabricator");
    }

    // 1️⃣ Check FabricatorCommission
    let commission = await FabricatorCommission.findOne({
      where: { customer_id },
      transaction: t,
    });

    if (!commission) {
      // 2️⃣ Get total_kw from lead
      const customer = await Customer.findOne({
        where: { id: customer_id },
        include: [
          {
            model: Lead,
            as: "lead",
            attributes: ["total_capacity", "installation_type"],
          },
        ],
        transaction: t,
      });

      if (!customer || !customer.lead) {
        throw new Error("Lead not found for this customer");
      }

      const total_kw = customer.lead.total_capacity / 1000;

      // 3️⃣ Get fabricator commission rate
      const fabricator = await Fabricator.findByPk(fabrication.fabricator_id, {
        transaction: t,
      });

      const calculatedCommission = total_kw * fabricator.commission_rate;

      console.log(total_kw); // ✅ CREATE commission (correct place)
      if (total_kw == 0) return;

      commission = await FabricatorCommission.create(
        {
          customer_id,
          fabricator_id: fabrication.fabricator_id,
          total_kw,
          commission: calculatedCommission,
          status: "pending",
        },
        { transaction: t },
      );
    }

    // 4️⃣ Mark fabrication done
    fabrication.status = "done";
    await fabrication.save({ transaction: t });

    // 5️⃣ Avoid duplicate wiring
    const existingWiring = await Wiring.findOne({
      where: { customer_id },
      transaction: t,
    });

    if (!existingWiring) {
      await Wiring.create(
        { customer_id, status: "pending" },
        { transaction: t },
      );
    }

    // 6️⃣ Update stages
    await CustomerStage.update(
      { status: "done", completed_at: new Date() },
      { where: { customer_id, stage_id: 8 }, transaction: t },
    );

    await CustomerStage.update(
      { status: "pending", started_at: new Date() },
      { where: { customer_id, stage_id: 9 }, transaction: t },
    );

    await t.commit();

    return {
      message: "Fabrication completed + commission created successfully",
      data: {
        fabrication,
        commission,
      },
    };
  } catch (error) {
    await t.rollback();
    console.error("Error:", error);
    throw error;
  }
}

async function assignFabricatorByCustomerId({
  customer_id,
  fabricator_id,
  date,
}) {
  const t = await sequelize.transaction();

  try {
    // 1️⃣ Find the fabrication record by customer_id
    const fabrication = await Fabrication.findOne({
      where: { customer_id },
      transaction: t,
    });

    if (!fabrication) {
      throw new Error("Fabrication record not found for this customer");
    }

    fabrication.fabricator_id = fabricator_id;
    fabrication.date = date;
    await fabrication.save({ transaction: t });

    await t.commit();

    return {
      success: true,
      message: `Fabricator assigned successfully for customer_id ${customer_id}`,
      data: fabrication,
    };
  } catch (error) {
    await t.rollback();
    console.error("Error assigning fabricator:", error);
    return { success: false, message: error.message };
  }
}

// 🔹 CREATE
async function addCar({ name, number }) {
  try {
    const [car, created] = await Car.findOrCreate({
      where: { number },
      defaults: { name, number },
    });

    if (!created) {
      return {
        success: false,
        message: "Car with this number already exists",
      };
    }

    return {
      success: true,
      data: car,
      message: "Car created successfully",
    };
  } catch (error) {
    console.error("Error creating car:", error);
    return { success: false, message: error.message };
  }
}

// 🔹 FETCH ALL
async function getAllCars() {
  try {
    const cars = await Car.findAll({
      order: [["created_at", "DESC"]],
    });

    return {
      success: true,
      data: cars,
    };
  } catch (error) {
    console.error("Error fetching cars:", error);
    return { success: false, message: error.message };
  }
}

// 🔹 UPDATE
async function updateCar(id, { name, number }) {
  const t = await sequelize.transaction();
  try {
    const car = await Car.findByPk(id, { transaction: t });

    if (!car) {
      throw new Error("Car not found");
    }

    // Check duplicate number
    if (number) {
      const existing = await Car.findOne({
        where: { number },
        transaction: t,
      });

      if (existing && existing.id !== car.id) {
        throw new Error("Car number already exists");
      }
    }

    // Update fields
    car.name = name ?? car.name;
    car.number = number ?? car.number;

    await car.save({ transaction: t });
    await t.commit();

    return {
      success: true,
      data: car,
      message: "Car updated successfully",
    };
  } catch (error) {
    await t.rollback();
    console.error("Error updating car:", error);
    return { success: false, message: error.message };
  }
}

// 🔹 CREATE
async function addDriver({ name, mobile }) {
  try {
    const [driver, created] = await Driver.findOrCreate({
      where: { mobile },
      defaults: { name, mobile },
    });

    if (!created) {
      return {
        success: false,
        message: "Driver with this mobile already exists",
      };
    }

    return {
      success: true,
      data: driver,
      message: "Driver created successfully",
    };
  } catch (error) {
    console.error("Error creating driver:", error);
    return { success: false, message: error.message };
  }
}

// 🔹 FETCH ALL
async function getAllDrivers() {
  try {
    const drivers = await Driver.findAll({
      order: [["created_at", "DESC"]],
    });

    return {
      success: true,
      data: drivers,
    };
  } catch (error) {
    console.error("Error fetching drivers:", error);
    return { success: false, message: error.message };
  }
}

// 🔹 UPDATE
async function updateDriver(id, { name, mobile }) {
  const t = await sequelize.transaction();
  try {
    const driver = await Driver.findByPk(id, { transaction: t });

    if (!driver) {
      throw new Error("Driver not found");
    }

    // Check duplicate mobile
    if (mobile) {
      const existing = await Driver.findOne({
        where: { mobile },
        transaction: t,
      });

      if (existing && existing.id !== driver.id) {
        throw new Error("Mobile number already exists");
      }
    }

    // Update fields
    driver.name = name ?? driver.name;
    driver.mobile = mobile ?? driver.mobile;

    await driver.save({ transaction: t });
    await t.commit();

    return {
      success: true,
      data: driver,
      message: "Driver updated successfully",
    };
  } catch (error) {
    await t.rollback();
    console.error("Error updating driver:", error);
    return { success: false, message: error.message };
  }
}

async function getAllDispatchesByStatus(status) {
  try {
    if (!status || !["pending", "done"].includes(status)) {
      throw new Error("Invalid status. Must be 'pending' or 'done'");
    }

    const dispatches = await Dispatch.findAll({
      where: { status },
      include: [
        {
          model: Customer,
          as: "customer",
          attributes: ["id", "lead_id"],
          include: [
            {
              model: Lead,
              as: "lead",
              attributes: ["id", "customer_name", "address", "contact_number"],
            },
          ],
        },
        {
          model: Driver,
          as: "driver",
          attributes: ["name"],
        },
        {
          model: Car,
          as: "car",
          attributes: ["name", "number"],
        },
      ],
      order: [["created_at", "DESC"]],
    });

    const result = dispatches.map((d) => ({
      id: d.id,
      customer_id: d.customer_id,

      // ✅ NEW
      driver_id: d.driver_id || null,
      car_id: d.car_id || null,
      lead_id: d.customer.lead.id,
      customer_name: d.customer?.lead?.customer_name || null,
      address: d.customer?.lead?.address || null,
      contact: d.customer?.lead?.contact_number || null,

      driver_name: d.driver?.name || null,
      vehicle: d.car ? `${d.car.name} (${d.car.number})` : null,

      status: d.status || null,
      date: d.created_at
        ? new Date(d.created_at).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : null,
    }));

    return result;
  } catch (error) {
    console.error("Error fetching dispatches:", error);
    throw error;
  }
}

async function deleteKitItem(kitItemId) {
  const t = await sequelize.transaction();

  try {
    if (!kitItemId) {
      throw new Error("kitItemId is required");
    }

    // 🔹 Step 1: Find kit item
    const kitItem = await KitItems.findOne({
      where: { id: kitItemId },
      transaction: t,
      lock: t.LOCK.UPDATE, // 🔒 prevent race condition
    });

    if (!kitItem) {
      throw new Error("Kit item not found");
    }

    const { inventory_id, qty } = kitItem;

    // 🔹 Step 2: If qty > 0 → return stock
    if (qty > 0) {
      const [updated] = await Inventory.update(
        {
          qty: sequelize.literal(`qty + ${qty}`),
        },
        {
          where: { id: inventory_id },
          transaction: t,
        },
      );

      if (updated === 0) {
        throw new Error("Failed to restore inventory stock");
      }
    }

    // 🔹 Step 3: Delete kit item
    await kitItem.destroy({ transaction: t });

    await t.commit();

    return {
      success: true,
      message: "Kit item deleted successfully",
    };
  } catch (error) {
    await t.rollback();
    console.error("❌ Error deleting kit item:", error);
    throw error;
  }
}

async function updateKitItemQty(kitItemId, changeQty, customerId) {
  const t = await sequelize.transaction();
  try {
    if (!kitItemId || changeQty == null) {
      throw new Error("kitItemId and qty are required");
    }

    changeQty = Number(changeQty);

    if (!Number.isInteger(changeQty) || changeQty === 0) {
      throw new Error("changeQty must be a non-zero integer");
    }

    // 🔹 Fetch kit item
    const kitItem = await KitItems.findOne({
      where: { id: kitItemId },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!kitItem) {
      throw new Error("Kit item not found");
    }

    const customer = await Customer.findByPk(customerId, {
      include: [{ model: Lead, as: "lead" }],
      transaction: t,
    });

    if (!customer || !customer.lead) {
      throw new Error("Customer or lead not found");
    }

    const registration = await CustomerRegistration.findOne({
      where: { customer_id: customerId },
      include: [{ model: FileGeneration, as: "file_generation" }],
      transaction: t,
    });

    if (!registration || !registration.file_generation) {
      throw new Error("Registration or file generation not found");
    }

    const file = registration.file_generation;
    const lead = customer.lead;

    const { inventory_id, qty: currentQty } = kitItem;

    // 🔹 Fetch inventory
    const inventory = await Inventory.findOne({
      where: { id: inventory_id },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!inventory) {
      throw new Error("Inventory not found");
    }

    let newKitQty = currentQty;
    let inventoryChange = 0;

    // 🟢 CASE 1: ALLOCATE (+)
    if (changeQty > 0) {
      if (inventory.qty < changeQty) {
        throw new Error("Not enough stock in inventory");
      }

      newKitQty = currentQty + changeQty;
      inventoryChange = -changeQty;
    }

    // 🔵 CASE 2: DEALLOCATE (-)
    if (changeQty < 0) {
      const absQty = Math.abs(changeQty);

      if (currentQty < absQty) {
        throw new Error("Cannot deallocate more than allocated");
      }

      newKitQty = currentQty - absQty;
      inventoryChange = absQty;
    }

    // 🔹 Update inventory (atomic safe)
    const [updated] = await Inventory.update(
      {
        qty: sequelize.literal(`qty + ${inventoryChange}`),
      },
      {
        where: { id: inventory_id },
        transaction: t,
      },
    );

    if (updated === 0) {
      throw new Error("Inventory update failed");
    }

    // 🔹 Update kit item
    await kitItem.update(
      {
        qty: newKitQty,
        status: newKitQty === 0 ? "pending" : "allocated",
      },
      { transaction: t },
    );

    if (inventory.category_id == 1) {
      // await lead.update({ number_of_panels: newKitQty }, { transaction: t });
      await file.update({ panel_quantity: newKitQty }, { transaction: t });
    }
    if (inventory.category_id == 3) {
      await lead.update({ number_of_inverters: newKitQty }, { transaction: t });
      await file.update({ inverter_quantity: newKitQty }, { transaction: t });
    }
    await t.commit();

    return {
      success: true,
      message: "Kit item updated successfully",
      data: {
        kitItemId,
        previousQty: currentQty,
        changeQty,
        updatedQty: newKitQty,
      },
    };
  } catch (error) {
    await t.rollback();
    console.error("❌ Error updating kit item:", error);
    throw error;
  }
}

async function getDispatchByCustomerId(customerId) {
  try {
    if (!customerId) {
      throw new Error("customerId is required");
    }

    const dispatch = await Dispatch.findOne({
      where: { customer_id: customerId },
      attributes: [
        "id",
        "customer_id",
        "driver_id",
        "car_id",
        "date",
        "created_at",
      ],
      include: [
        {
          model: Driver,
          as: "driver",
          attributes: ["id", "name"],
        },
        {
          model: Car,
          as: "car",
          attributes: ["id", "name"],
        },
      ],
    });

    // 🔹 if not found → return null
    if (!dispatch) {
      return null;
    }

    return {
      id: dispatch.id,
      customer_id: dispatch.customer_id,

      driver_id: dispatch.driver_id,
      driver_name: dispatch.driver?.name || null,
      date: dispatch.date,
      car_id: dispatch.car_id,
      car_name: dispatch.car?.name || null,

      created_at: dispatch.created_at,
    };
  } catch (error) {
    throw error;
  }
}
async function getFabricationByCustomerId(customerId) {
  try {
    if (!customerId) {
      throw new Error("customerId is required");
    }

    const fabrication = await Fabrication.findOne({
      where: { customer_id: customerId },
      attributes: [
        "id",
        "customer_id",
        "fabricator_id",
        "status",
        "date",
        "created_at",
        "updated_at",
      ],
      include: [
        {
          model: Fabricator,
          as: "fabricator",
          attributes: ["id", "name"],
        },
      ],
    });

    if (!fabrication) {
      return null;
    }

    // ✅ Fetch Fabricator Commission separately
    const commission = await FabricatorCommission.findOne({
      where: { customer_id: customerId },
      attributes: ["id", "commission", "total_kw", "status"],
    });

    return {
      id: fabrication.id,
      customer_id: fabrication.customer_id,

      fabricator_id: fabrication.fabricator_id,
      fabricator_name: fabrication.fabricator?.name || null,

      status: fabrication.status,
      date: fabrication.date,

      // ✅ Added commission data
      fabricator_commission: commission?.commission || 0,
      total_kw: commission?.total_kw || 0,
      commission_status: commission?.status || null,

      created_at: fabrication.created_at,
      updated_at: fabrication.updated_at,
    };
  } catch (error) {
    throw error;
  }
}

module.exports = {
  getAllDispatches,
  updateDispatchByCustomerId,
  getAllFabricators,
  addFabricator,
  updateFabricator,
  getAllFabrications,
  updateFabricationByCustomerId,
  assignFabricatorByCustomerId,
  addCar,
  getAllCars,
  updateCar,
  addDriver,
  getAllDrivers,
  updateDriver,
  getAllDispatchesByStatus,
  deleteKitItem,
  updateKitItemQty,
  getFabricationsByStatus,
  getDispatchByCustomerId,
  getFabricationByCustomerId,
};
