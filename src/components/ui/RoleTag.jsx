import { Tag } from './kit';

const ROLE_TAGS = {
  admin: { tone: 'accent', label: 'Admin' },
  operator: { tone: 'info', label: 'Operator' },
  guest: { tone: 'warning', label: 'Guest sandbox' },
  viewer: { tone: 'neutral', label: 'Read-only' },
};

// The role the backend granted (from /api/session), not what the browser assumes.
export default function RoleTag({ session }) {
  if (session.sessionStatus === 'error') {
    return <Tag $tone="warning" title={session.sessionError}>Role unknown</Tag>;
  }
  const cfg = ROLE_TAGS[session.role] || ROLE_TAGS.viewer;
  return <Tag $tone={cfg.tone} title={`Permissions: ${session.permissions.join(', ') || 'view only'}`}>{cfg.label}</Tag>;
}
