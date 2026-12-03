// Production Next.js replaces a thrown server-action message with a generic one, but it
// passes a preset `digest` through to the browser untouched. UserError carries its
// message there so forms can show it; errorMessage reads it back.
// ponytail: relies on Next keeping a preset digest (server/app-render/create-error-handler.js);
// if an upgrade drops that, users see the fallback text again. Upgrade path: return { error } from actions.
const PREFIX = 'user-error:'

export class UserError extends Error {
  digest: string
  constructor(message: string) {
    super(message)
    this.digest = PREFIX + message
  }
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.') {
  const digest = (err as { digest?: unknown })?.digest
  if (typeof digest === 'string' && digest.startsWith(PREFIX)) return digest.slice(PREFIX.length)
  // Any other digest marks a server error whose message production hides.
  if (typeof digest === 'string' || !(err instanceof Error) || !err.message) return fallback
  return err.message
}
