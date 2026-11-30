import styled from 'styled-components';
import { T } from '../../styles/theme';

// Kept for existing pages: now a flat, bordered panel (no glass blur or floating shadow).
const GlassCard = styled.div`
  flex: ${(p) => p.$flex || 1};
  display: flex;
  flex-direction: column;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  padding: 14px 16px;
  box-shadow: 0 1px 2px rgba(19, 32, 51, 0.04);
  overflow: visible;
`;

export default GlassCard;
