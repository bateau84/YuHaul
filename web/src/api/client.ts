// API client boundary. Operations with wired backend endpoints call the real
// REST API; remaining operations fall back to the in-memory mock layer. Set
// VITE_USE_MOCK=false to disable mock-backed functions where a real endpoint
// exists. Corpus import (ARS-002) calls its contract paths directly while the
// backend implementation is pending; it never falls back to mock data.
export { USE_MOCK } from './mock'

// Route CRUD is wired to the real backend.
export {
  listRoutes,
  getRoute,
  createRoute,
  updateRoute,
  deleteRoute,
  reorderRoutes,
} from './routes'

// Run list/detail/start operations are wired to the real backend.
export {
  listRuns,
  getRun,
  startRun,
  startDryRun,
  startReplay,
  startBacktest,
  stopRun,
  discardRun,
} from './runs'

// Overview is wired to the real backend.
export { getOverview } from './overview'

// Queue operations are wired to the real backend.
export {
  listErrors,
  retryError,
  dismissError,
  retryDeferred,
  discardDeferred,
} from './queue'

// Paged deferred queue, stranded-video re-queue and video search (ARS-017,
// video-search ARS-020). Types and clients only; no view uses them yet.
export { getDeferredPage } from './deferred-page'
export { getStrandedPreview, requeueStranded } from './stranded'
export { searchVideos, getVideo } from './video-search'

// Read-only channel scan records (discovery ARS-010).
export { getSourceFailures, getRunSourceFailures } from './source-failures'

// Analytics operations are wired to the real backend.
export {
  listChannels,
  getChannel,
  getTrends,
  getRouteMatchRates,
  getQuota,
  listRetentionPlaylists,
  createRetentionPlaylist,
  deleteRetentionPlaylist,
} from './analytics'

// Account operations are wired to the real backend.
export { getAccountStatus, disconnectAccount, initiateOAuth } from './account'

// Configuration-version operations are wired to the real backend.
export {
  listConfigVersions,
  getConfigVersion,
  diffConfigVersion,
  restoreConfigVersion,
  getSettings,
  updateSettings,
  getDuplicateThreshold,
  setDuplicateThreshold,
  setInitialUploadLookback,
} from './settings'

// Run video and decision detail endpoints are wired to the real backend.
export { getRunVideos, getDecisionDetail } from './run-videos'

// The saved playlist list and its explicit refresh (ADR-039) use the real backend.
export { getSavedPlaylists, refreshPlaylists } from './playlists'

// Corpus import follows the ARS-002 contract paths. The backend endpoints are
// not implemented yet, so failures surface as real errors rather than mocks.
export {
  previewCorpusImport,
  startCorpusImport,
  getCorpusImportStatus,
  getLatestCorpusImport,
  getCorpusImportMetadata,
  cancelCorpusImport,
} from './corpus-import'

// Advisory operations are wired to the real backend.
export {
  listAdvisories,
  listChannelAdvisories,
  dismissAdvisory,
  ignoreAdvisory,
  actOnAdvisory,
} from './advisory'
