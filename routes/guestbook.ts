/*
 * Copyright (c) 2014-2023 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import crypto from 'crypto'
import express, { NextFunction, Request, Response } from 'express'
import { GuestbookModel } from '../models/guestbook'

const RateLimit = require('express-rate-limit')
const he = require('he')

const NAME_MAX = 80
const EMAIL_MAX = 254
const MESSAGE_MAX = 1000
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CSRF_COOKIE = 'guestbookCsrf'

const router = express.Router()

interface GuestbookEntryView {
  name: string
  email: string
  message: string
  createdAt: string
}

interface GuestbookForm {
  name: string
  email: string
  message: string
  error: string
  saved: boolean
  csrf: string
  entries: GuestbookEntryView[]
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

async function loadEntries (): Promise<GuestbookEntryView[]> {
  // OX Agent: [javascript-sql-injection-prevention] SQL Injection prevented by parameterized queries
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

async function renderForm (req: Request, res: Response, fields: Omit<GuestbookForm, 'csrf' | 'entries'>): Promise<void> {
  const entries = await loadEntries()
  // OX Agent: [javascript-xss-prevention] XSS prevented by HTML escaping and output sanitization
  res.render('guestbook', {
    layout: false,
    name: he.encode(fields.name),
    email: he.encode(fields.email),
    message: he.encode(fields.message),
    error: he.encode(fields.error),
    saved: fields.saved,
    csrf: ensureCsrfToken(req, res),
    entries: entries.map((entry) => ({
      name: he.encode(entry.name),
      email: he.encode(entry.email),
      message: he.encode(entry.message),
      createdAt: he.encode(entry.createdAt)
    }))
  })
}

// eslint-disable-next-line @typescript-eslint/no-misused-promises
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    await renderForm(req, res, {
      name: '',
      email: '',
      message: '',
      error: '',
      saved: req.query.saved === '1'
    })
  } catch {
    next(new Error('Unable to load the guestbook'))
  }
})

// eslint-disable-next-line @typescript-eslint/no-misused-promises
router.post('/', new RateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many guestbook submissions. Please try again later.'
}), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const name = readField(req.body?.name, NAME_MAX)
  const email = readField(req.body?.email, EMAIL_MAX)
  const message = readField(req.body?.message, MESSAGE_MAX)
  const csrf = typeof req.body?.csrf === 'string' ? req.body.csrf : ''
  const expected = signedCookie(req, CSRF_COOKIE)
  const form = {
    name: name ?? '',
    email: email ?? '',
    message: message ?? ''
  }

  try {
    // OX Agent: [javascript-csrf-prevention] CSRF prevented by synchronizer token
    if (expected.length === 0 || csrf.length === 0 || !tokensMatch(expected, csrf)) {
      await renderForm(req, res, {
        ...form,
        error: 'Your session expired. Submit the form again.',
        saved: false
      })
      return
    }

    if (name === null || email === null || message === null || !EMAIL_PATTERN.test(email)) {
      await renderForm(req, res, {
        ...form,
        error: 'Enter a name, a valid email address, and a message.',
        saved: false
      })
      return
    }

    // OX Agent: [javascript-sql-injection-prevention] SQL Injection prevented by parameterized queries
    await GuestbookModel.create({
      name,
      email: email.toLowerCase(),
      message
    })
    res.redirect(303, '/guestbook?saved=1')
  } catch {
    next(new Error('Unable to save the guestbook note'))
  }
})

export default router
