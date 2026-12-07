export default {
  navigation: {
    dmarc: 'DMARC'
  },
  dmarc: {
    title: 'DMARC reports',
    scope: 'Last {days} days: {reports} from {providers}',
    reportCount: { one: '{count} report', other: '{count} reports' },
    providerCount: { one: '{count} provider', other: '{count} providers' },
    messageCount: { one: '{count} message', other: '{count} messages' },
    sourceCount: { one: '{count} source', other: '{count} sources' },
    messages: 'Messages reported',
    passed: 'Passed DMARC',
    passedShare: '{percent}% of messages',
    failed: 'Failed DMARC',
    verdictReady: 'Every message passed.',
    verdictAdvice: {
      quarantine: 'Policy can move to quarantine.',
      reject: 'Policy can move to reject.'
    },
    adviceHeldDays: 'Advice on a stronger policy waits for {needed} of reports; these cover {reported}.',
    adviceHeldSkipped: 'Advice on a stronger policy waits until every report can be read.',
    dayCount: { one: '{count} day', other: '{count} days' },
    verdictFailing: '{messages} from {sources} failed',
    sources: 'Sources',
    sourceIp: 'Source IP',
    reportedBy: 'Reported by',
    colMessages: 'Messages',
    colDkim: 'DKIM',
    colSpf: 'SPF',
    colDmarc: 'DMARC',
    colAction: 'Receiver action',
    actions: {
      none: 'Delivered',
      quarantine: 'Sent to spam',
      reject: 'Rejected'
    },
    actionOther: '"{value}"',
    actionMissing: 'Not stated',
    ofTotal: '{passed} of {total}',
    skipped: {
      one: '{count} report could not be read or trusted and was skipped.',
      other: '{count} reports could not be read or trusted and were skipped.'
    },
    emptyTitle: 'No reports yet',
    emptyBody: 'Providers send aggregate reports about once a day. A filter in Settings files them into a folder named DMARC, and they appear here once that folder holds some.',
    loading: 'Loading reports',
    error: 'The reports could not be loaded.',
    retry: 'Try again'
  }
};
