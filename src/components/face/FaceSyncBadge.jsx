import { faceLabel } from './faceLabels.js'
import './face.css'

const LOCAL_STATUS = {
  synced: ['statusSynced', 'is-synced'],
  pending: ['statusPending', 'is-pending'],
  error: ['statusError', 'is-error'],
}

const HR_STATUS = {
  synced: ['statusHrSynced', 'is-synced'],
  pending: ['statusHrPending', 'is-pending'],
  pending_photo: ['statusHrPending', 'is-pending'],
  processing: ['statusHrProcessing', 'is-pending'],
  error: ['statusHrError', 'is-error'],
}

/** Yuz rasmi va HR / mahalliy terminal sinxron holati. */
export default function FaceSyncBadge({
  status,
  photos = 0,
  hrEnabled = false,
  hrStatus = null,
  localDevices = 0,
  labels,
}) {
  if (!photos) {
    return <span className="face-badge is-muted">{faceLabel(labels, 'noPhotos')}</span>
  }

  if (localDevices > 0 && status && LOCAL_STATUS[status]) {
    const [key, tone] = LOCAL_STATUS[status]
    return <span className={`face-badge ${tone}`}>{faceLabel(labels, key)}</span>
  }

  if (hrEnabled) {
    const mapped = hrStatus && HR_STATUS[hrStatus]
    const [key, tone] = mapped || ['statusSaved', 'is-synced']
    return <span className={`face-badge ${tone}`}>{faceLabel(labels, key)}</span>
  }

  return <span className="face-badge is-synced">{faceLabel(labels, 'statusSaved')}</span>
}