import React from 'react';
import { HANDBOOK } from '@/app/docs/handbook-data';
import { APP_VERSION } from '@/lib/version';
import { HandbookViewer } from '@/components/docs/handbook-viewer';

/**
 * Server Component: Lädt die 90 KB Handbuchdaten serverseitig,
 * sodass sie nicht im Client-Bundle landen.
 */
export default function AdminDocsPage() {
  return <HandbookViewer chapters={HANDBOOK} version={APP_VERSION} />;
}
