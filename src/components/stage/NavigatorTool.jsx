import React from 'react';
import styled from 'styled-components';
import { T } from '../../styles/theme';

const ToolbarWrap = styled.div`
  position: absolute;
  top: 64px;
  right: 14px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
`;

const HomeButton = styled.button`
  height: 42px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid rgba(221, 227, 239, 0.92);
  background: rgba(255, 255, 255, 0.9);
  color: ${T.accent};
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: all 0.16s ease;
  box-shadow: 0 10px 26px rgba(13, 17, 23, 0.10);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;

  &:hover {
    color: ${T.text};
    border-color: rgba(23,72,200,0.18);
    transform: translateY(-1px);
  }

  svg {
    width: 16px;
    height: 16px;
    stroke: currentColor;
  }
`;

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5.5 10.5V20h13v-9.5" />
      <path d="M9.5 20v-5h5v5" />
    </svg>
  );
}

export default function NavigatorTool({ onResetView, children }) {
  return (
    <ToolbarWrap>
      <HomeButton onClick={onResetView} title="Home View">
        <HomeIcon />
        Home View
      </HomeButton>
      {children}
    </ToolbarWrap>
  );
}
