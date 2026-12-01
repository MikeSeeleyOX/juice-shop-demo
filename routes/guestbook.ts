/*
 * Copyright (c) 2014-2023 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import crypto from 'crypto'
import express, { NextFunction, Request, Response } from 'express'
import { GuestbookModel } from '../models/guestbook'

const RateLimit = require('express-rate-limit')

const NAME_MAX = 80
const EMAIL_MAX = 254
const MESSAGE_MAX = 1000
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CSRF_COOKIE = 'guestbookCsrf'

const router = express.Router()

const submissionLimit = new RateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many guestbook submissions. Please try again later.'
})

interface GuestbookForm {
  name: string
  email: string
  message: string
  error: string
  saved: boolean
  csrf: string
  entries: Array<{ name: string, email: string, message: string, createdAt: string }>
}

function tokensMatch (left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  if (leftBuffer.length !== rightBuffer.length) {
    return false
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer)
}

function signedCookie (req: Request, name: string): string {
  const signedCookies = (req as Request & { signedCookies?: Record<string, unknown> }).signedCookies
  const value = signedCookies?.[name]
  return typeof value === 'string' ? value : ''
}

function ensureCsrfToken (req: Request, res: Response): string {
  const existing = signedCookie(req, CSRF_COOKIE)
  if (existing.length > 0) {
    return existing
  }
  const token = crypto.randomBytes(32).toString('hex')
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    signed: true,
    path: '/guestbook'
  })
  return token
}

function readField (value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.replace(/\0/g, '').trim()
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    return null
  }
  return trimmed
}

function formatCreatedAt (value: Date): string {
  return value.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

async function loadEntries (): Promise<GuestbookForm['entries']> {
  const rows = await GuestbookModel.findAll({
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: 20
  })
  return rows.map((row) => ({
    name: row.name,
    email: row.email,
    message: row.message,
    createdAt: formatCreatedAt(row.createdAt)
  }))
}

async function renderForm (req: Request, res: Response, fields: Partial<GuestbookForm>): Promise<void> {
  const entries = await loadEntries()
  res.render('guestbook', {
    layout: false,
    name: fields.name ?? '',
    email: fields.email ?? '',
    message: fields.message ?? '',
    error: fields.error ?? '',
    saved: fields.saved ?? false,
    csrf: ensureCsrfToken(req, res),
    entries
  })
}

// eslint-disable-next-line @typescript-eslint/no-misused-promises
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    await renderForm(req, res, { saved: req.query.saved === '1' })
  } catch (error) {
    next(error)
  }
})

// eslint-disable-next-line @typescript-eslint/no-misused-promises
router.post('/', submissionLimit, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const name = readField(req.body?.name, NAME_MAX)
  const email = readField(req.body?.email, EMAIL_MAX)
  const message = readField(req.body?.message, MESSAGE_MAX)
  const submittedToken = typeof req.body?.csrf === 'string' ? req.body.csrf : ''
  const cookieToken = signedCookie(req, CSRF_COOKIE)

  try {
    if (submittedToken.length === 0 || cookieToken.length === 0 || !tokensMatch(submittedToken, cookieToken)) {
      await renderForm(req, res, {
        name: name ?? '',
        email: email ?? '',
        message: message ?? '',
        error: 'The form expired. Please submit it again.'
      })
      return
    }

    if (name === null || email === null || message === null || !EMAIL_PATTERN.test(email)) {
      await renderForm(req, res, {
        name: typeof req.body?.name === 'string' ? req.body.name.slice(0, NAME_MAX) : '',
        email: typeof req.body?.email === 'string' ? req.body.email.slice(0, EMAIL_MAX) : '',
        message: typeof req.body?.message === 'string' ? req.body.message.slice(0, MESSAGE_MAX) : '',
        error: 'Enter a name (up to 80 characters), a valid email, and a message (up to 1000 characters).'
      })
      return
    }

    await GuestbookModel.create({
      name,
      email: email.toLowerCase(),
      message
    })

    res.redirect(303, '/guestbook?saved=1')
  } catch (error) {
    next(error)
  }
})

export default router
