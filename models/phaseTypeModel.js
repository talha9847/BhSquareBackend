const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");

const PhaseType = sequelize.define(
  "PhaseType",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },

    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true,
    },
  },
  {
    tableName: "phase_type",
    timestamps: false,
  },
);

module.exports = { PhaseType };
