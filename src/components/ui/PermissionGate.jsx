import styled from 'styled-components';
import { useSession } from '../../context/Session';
import { Callout } from './kit';

const Fieldset = styled.fieldset`
  border: none;
  margin: 0;
  padding: 0;
  min-width: 0;
  display: grid;
  gap: 8px;
  &:disabled { opacity: 0.6; }
`;

// Disables every control inside when the backend has not granted ``permission`` (the server enforces it too).
export default function PermissionGate({ permission, action, children }) {
  const session = useSession();
  const allowed = session.can(permission);
  return (
    <>
      {!allowed && (
        <Callout tone="info" title="Read-only access">
          {session.sessionStatus === 'error'
            ? `Your permissions could not be confirmed (${session.sessionError}), so ${action} is disabled.`
            : `Sign in with an operator account to ${action}. ${session.isGuest ? 'Guests' : 'Your role'} can view this information but not change it.`}
        </Callout>
      )}
      <Fieldset disabled={!allowed} aria-disabled={!allowed}>{children}</Fieldset>
    </>
  );
}
