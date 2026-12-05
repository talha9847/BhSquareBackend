const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");

const Lead = sequelize.define(
  "Lead",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },

    customer_name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },

    contact_number: {
      type: DataTypes.STRING(15),
      allowNull: false,
    },

    site_visit_date: {
      type: DataTypes.DATEONLY,
    },

    source_id: {
      type: DataTypes.INTEGER,
    },

    address: {
      type: DataTypes.TEXT,
    },

    notes: {
      type: DataTypes.TEXT,
    },

    // Panel fields
    panel_wattage: {
      type: DataTypes.DECIMAL(10, 2),
    },
    number_of_panels: {
      type: DataTypes.INTEGER,
    },
    total_capacity: {
      type: DataTypes.DECIMAL(10, 2),
    },

    // Inverter fields
    inverter_kw: {
      type: DataTypes.DECIMAL(10, 2),
    },
    number_of_inverters: {
      type: DataTypes.INTEGER,
    },
    inverter_capacity: {
      type: DataTypes.DECIMAL(10, 2),
    },

    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "pending",
    },
    installation_type: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "Residential",
    },

    lead_temperature: {
      type: DataTypes.STRING(10),
      allowNull: false,
      defaultValue: "warm",
      validate: {
        isIn: {
          args: [["hot", "warm", "cold"]],
          msg: "lead_temperature must be hot, warm or cold",
        },
      },
    },

    // === tick-mark flags ===
    estimation_sent: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    site_visited: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },

    loan_required: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },

    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
    updated_at: {
      type: DataTypes.DATE,
    },
  },
  {
    tableName: "leads",
    timestamps: false,
  },
);

module.exports = { Lead };
