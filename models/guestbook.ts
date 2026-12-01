/*
 * Copyright (c) 2014-2023 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

/* jslint node: true */

import {
  Model,
  InferAttributes,
  InferCreationAttributes,
  DataTypes,
  CreationOptional,
  Sequelize
} from 'sequelize'

class Guestbook extends Model<
InferAttributes<Guestbook>,
InferCreationAttributes<Guestbook>
> {
  declare id: CreationOptional<number>
  declare name: string
  declare email: string
  declare message: string
  declare createdAt: CreationOptional<Date>
}

const GuestbookModelInit = (sequelize: Sequelize) => {
  Guestbook.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      name: {
        type: DataTypes.STRING(80),
        allowNull: false
      },
      email: {
        type: DataTypes.STRING(254),
        allowNull: false
      },
      message: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    },
    {
      tableName: 'Guestbooks',
      timestamps: false,
      sequelize
    }
  )
}

export { Guestbook as GuestbookModel, GuestbookModelInit }
