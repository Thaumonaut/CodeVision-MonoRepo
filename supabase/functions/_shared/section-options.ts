/** Locked template IDs/labels/values for Chronicle sections (persona, entryPoint, failureModes). Shared with chronicle-analyst. */
export const SECTION_OPTION_TEMPLATES = {
  persona: [
    { id: 'end-user', label: 'End user / customer', value: 'end-user' },
    { id: 'internal-ops', label: 'Internal operations', value: 'internal-ops' },
    { id: 'admin', label: 'Admin / power user', value: 'admin' },
    { id: 'developer', label: 'Developer / technical', value: 'developer' },
    { id: 'other', label: 'Other (describe)', value: 'other' },
  ],
  entryPoint: [
    { id: 'landing', label: 'Landing / home', value: 'landing' },
    { id: 'search', label: 'Search or discovery', value: 'search' },
    { id: 'notification', label: 'Notification / email', value: 'notification' },
    { id: 'direct-link', label: 'Direct link / deep link', value: 'direct-link' },
    { id: 'dashboard', label: 'Dashboard or menu', value: 'dashboard' },
    { id: 'other', label: 'Other (describe)', value: 'other' },
  ],
  failureModes: [
    { id: 'network', label: 'Network / connectivity', value: 'network' },
    { id: 'validation', label: 'Validation / invalid input', value: 'validation' },
    { id: 'permissions', label: 'Permissions / access denied', value: 'permissions' },
    { id: 'timeout', label: 'Timeout / slow response', value: 'timeout' },
    { id: 'conflict', label: 'Conflict / concurrent edit', value: 'conflict' },
    { id: 'other', label: 'Other (describe)', value: 'other' },
  ],
} as const;

export const SECTION_OPTION_TEMPLATES_JSON = JSON.stringify(SECTION_OPTION_TEMPLATES);

export const TEMPLATE_SECTIONS = ['persona', 'entryPoint', 'failureModes'] as const;
