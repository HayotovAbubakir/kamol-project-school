import { hrIntegrationEnabled } from './config.js'
import { runHrMonitoringPoll } from './monitoring.js'
import { runHrOrphanCleanup, runHrStudentSyncJobs } from './student-sync.js'

export { enqueueHrStudentJob, removeStudentFromHr } from './student-sync.js'
export { hrIntegrationEnabled } from './config.js'

/** Cron: alohida xatolik — boshqa vazifalar ishlaydi. */
export async function runHrScheduledTasks(env) {
  if (!hrIntegrationEnabled(env)) return { enabled: false }
  const out = { enabled: true, monitoring: null, students: null, orphans: null }
  try {
    out.monitoring = await runHrMonitoringPoll(env)
  } catch (error) {
    console.error('HR monitoring poll failed', error instanceof Error ? error.name : 'UnknownError')
    out.monitoring = { error: error instanceof Error ? error.message : 'failed' }
  }
  try {
    out.students = await runHrStudentSyncJobs(env)
  } catch (error) {
    console.error('HR student sync failed', error instanceof Error ? error.name : 'UnknownError')
    out.students = { error: error instanceof Error ? error.message : 'failed' }
  }
  try {
    out.orphans = await runHrOrphanCleanup(env)
  } catch (error) {
    console.error('HR orphan cleanup failed', error instanceof Error ? error.name : 'UnknownError')
    out.orphans = { error: error instanceof Error ? error.message : 'failed' }
  }
  return out
}