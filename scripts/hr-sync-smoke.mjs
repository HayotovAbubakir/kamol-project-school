#!/usr/bin/env node
/**
 * Production D1: HR job holatini ko‘rsatadi va kerak bo‘lsa navbatni qayta ochadi.
 * Cron (har daqiqa) runHrStudentSyncJobs ni o‘zi chaqiradi.
 */
import { spawnSync } from 'node:child_process'

const STUDENT_ID = process.argv[2] || '2edb0be6-6f1b-43e8-ab94-a1be18247603'
const RESET = process.argv.includes('--reset')
const WAIT_SEC = Number(process.env.HR_SMOKE_WAIT || 75)

function d1(sql) {
  const out = spawnSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'kamol-school-db', '--remote', '--command', sql, '--json'],
    { encoding: 'utf8', cwd: process.cwd() },
  )
  if (out.status !== 0) {
    console.error(out.stderr || out.stdout)
    process.exit(out.status || 1)
  }
  try {
    return JSON.parse(out.stdout)
  } catch {
    console.log(out.stdout)
    return null
  }
}

function readJob(payload) {
  const row = payload?.[0]?.results?.[0]
  return row || null
}

function printJob(label, row) {
  if (!row) {
    console.log(`${label}: (topilmadi)`)
    return
  }
  console.log(`${label}:`, {
    name: row.name,
    job_status: row.status,
    hr_sync_status: row.hr_sync_status,
    hr_employee_id: row.hr_employee_id,
    last_error: row.last_error || row.hr_sync_error || '',
    attempts: row.attempts,
  })
}

if (RESET) {
  d1(`UPDATE hr_student_jobs SET status='pending', attempts=0, next_attempt_at=0, last_error='', updated_at=datetime('now') WHERE student_id='${STUDENT_ID}'`)
  d1(`UPDATE students SET hr_sync_status='pending', hr_sync_error='' WHERE id='${STUDENT_ID}'`)
  console.log('Navbat qayta ochildi, cron kutilyapti…')
}

printJob('Hozir', readJob(d1(`SELECT j.status, j.attempts, j.last_error, s.name, s.hr_sync_status, s.hr_sync_error, s.hr_employee_id FROM hr_student_jobs j JOIN students s ON s.id=j.student_id WHERE j.student_id='${STUDENT_ID}'`)))

if (RESET) {
  console.log(`Kutilmoqda ${WAIT_SEC}s (cron)…`)
  await new Promise((r) => setTimeout(r, WAIT_SEC * 1000))
  const after = readJob(d1(`SELECT j.status, j.attempts, j.last_error, s.name, s.hr_sync_status, s.hr_sync_error, s.hr_employee_id FROM hr_student_jobs j JOIN students s ON s.id=j.student_id WHERE j.student_id='${STUDENT_ID}'`))
  printJob('Keyin', after)
  if (after?.hr_sync_status === 'synced' && after?.hr_employee_id) {
    console.log('OK: HR synced')
    process.exit(0)
  }
  process.exit(2)
}