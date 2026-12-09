import { call, errorText } from '../api';

/**
 * Records an export in the audit log. The export itself is client-side and has already been
 * handed to the user, so a failed log write does not block it, but it is never silent: it goes to
 * the console with the "[ui] ... failed" prefix that the release checklist greps for.
 */
export function logExportCall(payload: {
  kind: string;
  target?: string;
  limitationsVersion?: number;
}): Promise<void> {
  return call('logExport', payload).then(
    () => undefined,
    (e: unknown) => {
      console.error(`[ui] logExport failed (${payload.kind})`, errorText(e));
    },
  );
}
