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
// With ``sandboxPermission`` (anonymous guests), controls stay enabled and the work goes to a private sandbox.
export default function PermissionGate({ permission, sandboxPermission, action, children }) {
  const session = useSession();
  const shared = session.can(permission);
  const sandbox = !shared && Boolean(sandboxPermission) && session.can(sandboxPermission);
  const allowed = shared || sandbox;
  return (
    <>
      {sandbox && (
        <Callout tone="info" title="Guest sandbox">
          You can try this as a guest. What you record is visible only to this guest session, expires after 24 hours and
          does not change the shared maintenance plan.
        </Callout>
      )}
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
