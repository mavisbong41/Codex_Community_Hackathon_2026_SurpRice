import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import logoSrc from './assets/SurpRice_logo.svg';

const fadeUp = keyframes`
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
`;

const sweep = keyframes`
  from { transform: translateX(-120%); }
  to { transform: translateX(120%); }
`;

const pulse = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: .45; }
`;

const Root = styled.div`
  min-height: 100vh;
  width: 100%;
  display: grid;
  grid-template-columns: minmax(520px, 1.15fr) minmax(380px, .85fr);
  background:
    linear-gradient(90deg, rgba(15,23,42,.045) 1px, transparent 1px),
    linear-gradient(0deg, rgba(15,23,42,.04) 1px, transparent 1px),
    #f6f8fb;
  background-size: 36px 36px;
  color: #0f172a;
  font-family: 'Plus Jakarta Sans', 'DM Sans', sans-serif;
  overflow: hidden;

  @media (max-width: 980px) {
    grid-template-columns: 1fr;
    overflow: auto;
  }
`;

const OperationsSide = styled.section`
  position: relative;
  padding: 34px;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  border-right: 1px solid #dbe3ef;
  background:
    radial-gradient(circle at 24% 24%, rgba(37,99,235,.11), transparent 28%),
    radial-gradient(circle at 74% 72%, rgba(5,150,105,.09), transparent 26%),
    rgba(255,255,255,.42);
`;

const BrandRow = styled.div`
  display: flex;
  align-items: center;
  gap: 14px;
  animation: ${fadeUp} .45s ease both;
`;

const LogoBox = styled.div`
  width: 46px;
  height: 46px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid #dbe3ef;
  box-shadow: 0 12px 28px rgba(15,23,42,.08);
  display: grid;
  place-items: center;
`;

const Logo = styled.img`
  width: 30px;
  height: 30px;
`;

const BrandName = styled.div`
  font-size: 1.28rem;
  font-weight: 800;
  letter-spacing: -.03em;
`;

const BrandMeta = styled.div`
  margin-top: 2px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .56rem;
  letter-spacing: .18em;
  text-transform: uppercase;
  color: #2563eb;
`;

const Hero = styled.div`
  margin-top: auto;
  margin-bottom: auto;
  max-width: 760px;
  animation: ${fadeUp} .55s .08s ease both;
`;

const Eyebrow = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid #cbd5e1;
  background: rgba(255,255,255,.68);
  border-radius: 999px;
  padding: 7px 11px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .58rem;
  font-weight: 700;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: #475569;
`;

const LiveDot = styled.span`
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #059669;
  box-shadow: 0 0 0 4px rgba(5,150,105,.12);
  animation: ${pulse} 1.9s ease infinite;
`;

const HeroTitle = styled.h1`
  margin: 26px 0 0;
  max-width: 680px;
  font-size: clamp(2.7rem, 5.4vw, 5.35rem);
  line-height: .93;
  letter-spacing: -.065em;
  font-weight: 760;
  color: #0f172a;
`;

const HeroCopy = styled.p`
  margin: 22px 0 0;
  max-width: 610px;
  font-size: 1rem;
  line-height: 1.75;
  color: #475569;
`;

const Architecture = styled.div`
  margin-top: 30px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
`;

const Node = styled.div`
  min-height: 96px;
  border: 1px solid #dbe3ef;
  background: rgba(255,255,255,.76);
  border-radius: 8px;
  padding: 13px;
  position: relative;
  overflow: hidden;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 3px;
    background: ${(p) => p.$tone};
  }
`;

const NodeLabel = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .52rem;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: #64748b;
`;

const NodeValue = styled.div`
  margin-top: 12px;
  font-size: 1.15rem;
  font-weight: 800;
  color: #0f172a;
`;

const NodeSub = styled.div`
  margin-top: 6px;
  font-size: .68rem;
  line-height: 1.45;
  color: #64748b;
`;

const FormSide = styled.section`
  min-height: 100vh;
  padding: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255,255,255,.72);
  backdrop-filter: blur(16px);
`;

const LoginPanel = styled.div`
  width: min(100%, 430px);
  border: 1px solid #dbe3ef;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 24px 70px rgba(15,23,42,.12);
  overflow: hidden;
  animation: ${fadeUp} .55s .12s ease both;
`;

const PanelHeader = styled.div`
  padding: 24px 24px 18px;
  border-bottom: 1px solid #eef2f7;
`;

const PanelKicker = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .54rem;
  font-weight: 800;
  letter-spacing: .16em;
  text-transform: uppercase;
  color: #2563eb;
`;

const PanelTitle = styled.div`
  margin-top: 10px;
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: -.035em;
`;

const PanelBody = styled.div`
  padding: 22px 24px 24px;
`;

const Field = styled.label`
  display: block;
  margin-bottom: 14px;
`;

const FieldLabel = styled.div`
  margin-bottom: 7px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .54rem;
  font-weight: 800;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: #64748b;
`;

const Input = styled.input`
  width: 100%;
  box-sizing: border-box;
  border: 1px solid ${(p) => (p.$focused ? '#2563eb' : '#dbe3ef')};
  border-radius: 8px;
  background: ${(p) => (p.$focused ? '#fff' : '#f8fafc')};
  padding: 13px 13px;
  outline: none;
  color: #0f172a;
  font-size: .84rem;
  font-weight: 650;
  transition: border-color .16s, box-shadow .16s, background .16s;
  box-shadow: ${(p) => (p.$focused ? '0 0 0 4px rgba(37,99,235,.1)' : 'none')};

  &::placeholder {
    color: #94a3b8;
    font-weight: 500;
  }
`;

const Submit = styled.button`
  width: 100%;
  border: 0;
  border-radius: 8px;
  padding: 13px 14px;
  margin-top: 4px;
  color: ${(p) => (p.disabled ? '#94a3b8' : '#fff')};
  background: ${(p) => (p.disabled ? '#e2e8f0' : '#1748c8')};
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .64rem;
  font-weight: 800;
  letter-spacing: .14em;
  text-transform: uppercase;
  cursor: ${(p) => (p.disabled ? 'not-allowed' : 'pointer')};
  position: relative;
  overflow: hidden;
  box-shadow: ${(p) => (p.disabled ? 'none' : '0 12px 24px rgba(23,72,200,.24)')};

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255,255,255,.18), transparent);
    animation: ${(p) => (p.disabled ? 'none' : sweep)} 2.8s ease infinite;
  }
`;

const Guest = styled.button`
  width: 100%;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  padding: 12px 14px;
  margin-top: 10px;
  background: #fff;
  color: #475569;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .6rem;
  font-weight: 800;
  letter-spacing: .12em;
  text-transform: uppercase;
  cursor: pointer;
  transition: border-color .16s, color .16s, background .16s;

  &:hover {
    border-color: #93c5fd;
    color: #1748c8;
    background: #eff6ff;
  }
`;

const TrustGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 18px;
`;

const TrustItem = styled.div`
  border: 1px solid #e2e8f0;
  border-radius: 7px;
  padding: 9px;
  background: #f8fafc;
`;

const TrustValue = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .66rem;
  font-weight: 800;
  color: ${(p) => p.$color || '#0f172a'};
`;

const TrustLabel = styled.div`
  margin-top: 3px;
  font-size: .56rem;
  line-height: 1.35;
  color: #64748b;
`;

const Footer = styled.div`
  padding: 13px 24px;
  border-top: 1px solid #eef2f7;
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .52rem;
  letter-spacing: .08em;
  color: #94a3b8;
`;

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [focusField, setFocusField] = useState(null);
  const navigate = useNavigate();

  const canSubmit = email.length > 0 && password.length > 0;

  const enter = (userData) => {
    onLogin(userData);
    navigate('/welcome');
  };

  const handleLogin = () => {
    if (!canSubmit) return;
    enter({ email });
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter') handleLogin();
  };

  return (
    <Root>
      <OperationsSide>
        <BrandRow>
          <LogoBox>
            <Logo src={logoSrc} alt="SurpRice" />
          </LogoBox>
          <div>
            <BrandName>SurpRice</BrandName>
            <BrandMeta>Predictive Maintenance Twin</BrandMeta>
          </div>
        </BrandRow>

        <Hero>
          <Eyebrow><LiveDot /> Backend connected · Model ready</Eyebrow>
          <HeroTitle>Rice mill operations, mirrored and predicted.</HeroTitle>
          <HeroCopy>
            Secure access to the SME digital twin: live telemetry, Firebase history,
            trained RUL inference, anomaly change-points, and maintenance planning
            in one operator console.
          </HeroCopy>

          <Architecture>
            <Node $tone="#2563eb">
              <NodeLabel>Ingestion</NodeLabel>
              <NodeValue>1,800 rows</NodeValue>
              <NodeSub>Seeded temperature, vibration, load and energy telemetry.</NodeSub>
            </Node>
            <Node $tone="#059669">
              <NodeLabel>Model</NodeLabel>
              <NodeValue>GBR v2</NodeValue>
              <NodeSub>Persisted RUL regressor with noise-aware features.</NodeSub>
            </Node>
            <Node $tone="#d97706">
              <NodeLabel>Risk</NodeLabel>
              <NodeValue>RUL alerts</NodeValue>
              <NodeSub>Change-point and factor explanations for operators.</NodeSub>
            </Node>
            <Node $tone="#7c3aed">
              <NodeLabel>Action</NodeLabel>
              <NodeValue>Schedule</NodeValue>
              <NodeSub>Maintenance actions stored through the backend API.</NodeSub>
            </Node>
          </Architecture>
        </Hero>
      </OperationsSide>

      <FormSide>
        <LoginPanel>
          <PanelHeader>
            <PanelKicker>Operator Access</PanelKicker>
            <PanelTitle>Sign in to the digital twin</PanelTitle>
          </PanelHeader>

          <PanelBody>
            <Field>
              <FieldLabel>Email</FieldLabel>
              <Input
                type="email"
                placeholder="operator@rice-mill.local"
                value={email}
                $focused={focusField === 'email'}
                onFocus={() => setFocusField('email')}
                onBlur={() => setFocusField(null)}
                onChange={(event) => setEmail(event.target.value)}
                onKeyDown={handleKeyDown}
              />
            </Field>

            <Field>
              <FieldLabel>Password</FieldLabel>
              <Input
                type="password"
                placeholder="Enter secure password"
                value={password}
                $focused={focusField === 'password'}
                onFocus={() => setFocusField('password')}
                onBlur={() => setFocusField(null)}
                onChange={(event) => setPassword(event.target.value)}
                onKeyDown={handleKeyDown}
              />
            </Field>

            <Submit onClick={handleLogin} disabled={!canSubmit}>
              Enter Operations Center
            </Submit>
            <Guest onClick={() => enter({ email: 'guest' })}>
              Continue as Review Guest
            </Guest>

            <TrustGrid>
              <TrustItem>
                <TrustValue $color="#059669">API</TrustValue>
                <TrustLabel>FastAPI service</TrustLabel>
              </TrustItem>
              <TrustItem>
                <TrustValue $color="#2563eb">DB</TrustValue>
                <TrustLabel>Firebase history</TrustLabel>
              </TrustItem>
              <TrustItem>
                <TrustValue $color="#d97706">RUL</TrustValue>
                <TrustLabel>Model inference</TrustLabel>
              </TrustItem>
            </TrustGrid>
          </PanelBody>

          <Footer>
            <span>SurpRice v2.1</span>
            <span>ASEAN SME Resilience</span>
          </Footer>
        </LoginPanel>
      </FormSide>
    </Root>
  );
}
