import type { QuestionCardOption } from '@/lib/types';

/** Predefined option templates for Chronicle sections that use fixed choice sets. Must match ticket-locked schema in supabase/functions/_shared/section-options.ts. */
export const SECTION_OPTION_TEMPLATES: {
  persona: QuestionCardOption[];
  entryPoint: QuestionCardOption[];
  failureModes: QuestionCardOption[];
} = {
  persona: [
    { id: 'end-user', label: 'End user of the product', value: 'end-user' },
    { id: 'admin', label: 'Admin / internal operator', value: 'admin' },
    { id: 'external-partner', label: 'External partner / API consumer', value: 'external-partner' },
    { id: 'custom', label: 'Custom persona', value: 'custom' },
  ],
  entryPoint: [
    { id: 'notification', label: 'Push notification or email', value: 'notification' },
    { id: 'direct-nav', label: 'Direct navigation / bookmark', value: 'direct-nav' },
    { id: 'in-app-trigger', label: 'In-app trigger or CTA', value: 'in-app-trigger' },
    { id: 'search', label: 'Search or discovery', value: 'search' },
  ],
  failureModes: [
    { id: 'network-error', label: 'Network/connectivity failure', value: 'network-error' },
    { id: 'validation-error', label: 'Validation or input error', value: 'validation-error' },
    { id: 'permission-error', label: 'Permission denied', value: 'permission-error' },
    { id: 'data-missing', label: 'Required data missing', value: 'data-missing' },
  ],
};
