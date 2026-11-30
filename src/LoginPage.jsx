import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import logoSrc from './assets/SurpRice_logo.svg';
import { Icon } from './components/ui/icons';
import { Button, Field, SourceTag, TextInput } from './components/ui/kit';
import { T } from './styles/theme';

const Root = styled.main`
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(360px, 460px);
  background: ${T.bg};
  @media (max-width: 860px) { grid-template-columns: 1fr; }
`;

const Intro = styled.section`
  padding: 40px 56px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 28px;
  position: relative;
  border-right: 1px solid ${T.border};
  background: ${T.surface};
  @media (max-width: 860px) {
    border-right: none; border-bottom: 1px solid ${T.border}; padding: 80px 20px 28px;
    & > div:first-child { left: 20px; }
  }
`;

const Brand = styled.div`
  position: absolute;
  top: 28px;
  left: 56px;
  display: flex;
  align-items: center;
  gap: 10px;
  img { height: 34px; }
  strong { font-size: 16px; }
  span { display: block; font-size: 12px; color: ${T.muted}; }
`;

const Headline = styled.h1`
  font-size: 26px;
  font-weight: 600;
  line-height: 1.25;
  max-width: 560px;
  color: ${T.text};
`;

const Lead = styled.p`
  font-size: 14px;
  line-height: 1.6;
  color: ${T.sub};
  max-width: 600px;
`;

const Capabilities = styled.ul`
  list-style: none;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border: 1px solid ${T.border};
  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
    li { border-right: none !important; border-bottom: 1px solid ${T.border} !important; }
    li:last-child { border-bottom: none !important; }
  }
  border-radius: 8px;
  max-width: 720px;
  li {
    display: grid;
    grid-template-columns: 18px 1fr;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid ${T.border};
    &:nth-child(odd) { border-right: 1px solid ${T.border}; }
    &:nth-last-child(-n+2) { border-bottom: none; }
    font-size: 12.5px;
    color: ${T.sub};
    line-height: 1.5;
  }
  li strong { display: block; color: ${T.text}; font-size: 13px; font-weight: 600; }
  svg { color: ${T.accent}; margin-top: 2px; }
`;

const Sources = styled.div`
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 12px;
  color: ${T.muted};
`;

const FormSide = styled.section`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px 24px;
`;

const Form = styled.form`
  width: 100%;
  max-width: 360px;
  display: grid;
  gap: 14px;
  h2 { font-size: 18px; font-weight: 600; }
  p { font-size: 12.5px; color: ${T.sub}; line-height: 1.5; }
`;

const Divider = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
  color: ${T.muted};
  &::before, &::after { content: ''; flex: 1; height: 1px; background: ${T.border}; }
`;

const Note = styled.p`
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid ${T.border};
  border-radius: 6px;
  background: ${T.surfaceAlt};
  font-size: 12px !important;
  svg { flex-shrink: 0; color: ${T.muted}; margin-top: 1px; }
`;

const CAPABILITIES = [
  ['twin', 'Factory digital twin', 'Three lines and twelve machines with status from the backend prediction service.'],
  ['dashboard', 'Telemetry and RUL', 'Channel history, change points, degradation evidence and remaining useful life with its basis.'],
  ['wrench', 'Maintenance planning', 'Evidence-based recommendations you can schedule, reschedule and complete.'],
  ['bearing', 'Real bearing data', 'XJTU-SY run-to-failure vibration replayed as historical lab evidence.'],
];

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  const canSubmit = email.length > 0 && password.length > 0;

  const enter = (userData) => {
    onLogin(userData);
    navigate('/welcome');
  };

  const submit = (event) => {
    event.preventDefault();
    if (canSubmit) enter({ email });
  };

  return (
    <Root>
      <Intro>
        <Brand>
          <img src={logoSrc} alt="" />
          <div><strong>SurpRice</strong><span>Predictive maintenance for rice mills</span></div>
        </Brand>
        <div style={{ display: 'grid', gap: 12 }}>
          <Headline>Monitor machine condition, plan maintenance, and see the evidence behind every prediction.</Headline>
          <Lead>
            An operator workspace combining a 3D factory twin, condition monitoring and maintenance planning. Every figure is tagged with where
            it comes from, so demo data is never mistaken for plant measurements.
          </Lead>
        </div>
        <Capabilities>
          {CAPABILITIES.map(([icon, title, text]) => (
            <li key={title}><Icon name={icon} /><div><strong>{title}</strong>{text}</div></li>
          ))}
        </Capabilities>
        <Sources>
          Data sources used in this demo:
          <SourceTag source="synthetic" />
          <SourceTag source="benchmark" />
          <SourceTag source="measured" />
        </Sources>
      </Intro>

      <FormSide>
        <Form onSubmit={submit} aria-label="Sign in">
          <div style={{ display: 'grid', gap: 4 }}>
            <h2>Sign in</h2>
            <p>Use your operator email, or continue as a guest to review the demo.</p>
          </div>
          <Field>Email
            <TextInput type="email" autoComplete="username" placeholder="operator@rice-mill.local" value={email}
              onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field>Password
            <TextInput type="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" $variant="primary" disabled={!canSubmit}>Sign in</Button>
          <Divider>or</Divider>
          <Button onClick={() => enter({ email: 'guest' })}>Continue as Review Guest</Button>
          <Note><Icon name="info" size={14} />
            <span>Demo access only: sign-in is checked in the browser, not by a server, and grants no extra permissions.</span>
          </Note>
        </Form>
      </FormSide>
    </Root>
  );
}
