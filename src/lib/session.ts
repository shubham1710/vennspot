import { decodeShareState, type SharedState } from './share'

const KEY = 'vennspot:session:v1'

export interface StoredSession {
  /** Encoded share hash of the last working state. */
  hash: string
  /** Live invite id, so reopening the app resumes syncing members. */
  inviteId?: string
  /** Last poll id, so it can be reopened without remembering the code. */
  lastPollId?: string
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const storage = (): StorageLike | null => {
  try {
    return window.localStorage
  } catch {
    // Private mode or a blocked storage API — the app still works via the URL.
    return null
  }
}

export function readSession(store: StorageLike | null = storage()): StoredSession | null {
  if (!store) return null

  try {
    const raw = store.getItem(KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw) as Partial<StoredSession>
    if (typeof parsed?.hash !== 'string') return null

    return {
      hash: parsed.hash,
      inviteId: typeof parsed.inviteId === 'string' ? parsed.inviteId : undefined,
      lastPollId: typeof parsed.lastPollId === 'string' ? parsed.lastPollId : undefined,
    }
  } catch {
    return null
  }
}

function write(store: StorageLike | null, value: StoredSession): void {
  try {
    store?.setItem(KEY, JSON.stringify(value))
  } catch {
    // Quota or permission error: persistence is best-effort.
  }
}

/** Saves the current working state, keeping the remembered poll id. */
export function writeSession(
  patch: { hash: string; inviteId?: string },
  store: StorageLike | null = storage(),
): void {
  const current = readSession(store)
  write(store, { hash: patch.hash, inviteId: patch.inviteId, lastPollId: current?.lastPollId })
}

export function rememberPoll(pollId: string, store: StorageLike | null = storage()): void {
  const current = readSession(store)
  write(store, {
    hash: current?.hash ?? '',
    inviteId: current?.inviteId,
    lastPollId: pollId,
  })
}

export function readLastPoll(store: StorageLike | null = storage()): string | null {
  return readSession(store)?.lastPollId ?? null
}

/**
 * The URL hash wins (a shared link should open that exact group); otherwise
 * the last session this browser used is restored, so leaving for a poll and
 * coming back never loses the people, settings or invite.
 */
export function restoreSession(hash: string): SharedState | null {
  const fromUrl = decodeShareState(hash)
  if (fromUrl) return fromUrl

  const stored = readSession()
  return stored ? decodeShareState(stored.hash) : null
}
