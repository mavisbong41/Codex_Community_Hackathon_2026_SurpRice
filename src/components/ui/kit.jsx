// SurpRice UI kit: flat bordered panels, compact controls, honest state blocks.
import styled, { css } from 'styled-components';
import { FONT, SOURCE_COLORS, STATUS_CONFIG, T } from '../../styles/theme';
import { Icon } from './icons';

export const Panel = styled.section`
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  ${(p) => p.$fill && css`height: 100%;`}
`;

export const PanelHeader = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 10px 6px 14px;
  border-bottom: 1px solid ${T.border};
  background: ${T.surfaceAlt};
  border-radius: 8px 8px 0 0;
  flex-shrink: 0;
`;

export const PanelTitle = styled.h2`
  font-size: 12.5px;
  font-weight: 600;
  color: ${T.text};
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

export const PanelMeta = styled.span`
  font-size: 11.5px;
  color: ${T.muted};
  font-weight: 400;
`;

export const PanelActions = styled.div`
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
`;

export const PanelBody = styled.div`
  padding: ${(p) => p.$pad ?? '12px 14px'};
  min-height: 0;
  ${(p) => p.$scroll && css`overflow: auto; flex: 1;`}
`;

export const SectionLabel = styled.div`
  font-size: 11px;
  font-weight: 600;
  color: ${T.muted};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  margin-bottom: 6px;
`;

const buttonVariants = {
  primary: css`
    background: ${T.accent}; color: #fff; border-color: ${T.accent};
    &:hover:not(:disabled) { background: ${T.accentInk}; border-color: ${T.accentInk}; }
  `,
  secondary: css`
    background: ${T.surface}; color: ${T.text}; border-color: ${T.borderStrong};
    &:hover:not(:disabled) { background: ${T.surfaceAlt}; border-color: ${T.muted}; }
  `,
  ghost: css`
    background: transparent; color: ${T.sub}; border-color: transparent;
    &:hover:not(:disabled) { background: ${T.surfaceSunk}; color: ${T.text}; }
  `,
  danger: css`
    background: ${T.surface}; color: ${T.danger}; border-color: rgba(194,50,58,.45);
    &:hover:not(:disabled) { background: ${T.dangerL}; }
  `,
};

export const Button = styled.button.attrs((p) => ({ type: p.type || 'button' }))`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: ${(p) => (p.$size === 'sm' ? '26px' : '30px')};
  padding: 0 ${(p) => (p.$size === 'sm' ? '8px' : '12px')};
  border: 1px solid transparent;
  border-radius: 5px;
  font-size: ${(p) => (p.$size === 'sm' ? '12px' : '12.5px')};
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background .12s, border-color .12s, color .12s;
  ${(p) => buttonVariants[p.$variant || 'secondary']}
  &:disabled { opacity: .45; cursor: not-allowed; }
`;

export const IconButton = styled.button.attrs((p) => ({ type: 'button', 'aria-pressed': p.$active ? true : undefined }))`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 5px;
  border: 1px solid ${(p) => (p.$active ? T.accent : 'transparent')};
  background: ${(p) => (p.$active ? T.accentL : 'transparent')};
  color: ${(p) => (p.$active ? T.accentInk : T.sub)};
  cursor: pointer;
  &:hover:not(:disabled) { background: ${(p) => (p.$active ? T.accentL : T.surfaceSunk)}; color: ${T.text}; }
  &:disabled { opacity: .4; cursor: not-allowed; }
`;

export const Segmented = styled.div`
  display: inline-flex;
  background: ${T.surfaceSunk};
  border-radius: 6px;
  padding: 2px;
  gap: 2px;
`;

export const SegmentButton = styled.button.attrs((p) => ({ type: 'button', 'aria-pressed': p.role === 'tab' ? undefined : !!p.$active, 'aria-selected': p.role === 'tab' ? !!p.$active : undefined }))`
  height: 24px;
  padding: 0 10px;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  color: ${(p) => (p.$active ? T.text : T.sub)};
  background: ${(p) => (p.$active ? T.surface : 'transparent')};
  box-shadow: ${(p) => (p.$active ? '0 1px 2px rgba(19,32,51,.12)' : 'none')};
  &:hover { color: ${T.text}; }
`;

const tagTones = {
  neutral: [T.sub, T.surfaceSunk],
  info: [T.info, T.infoL],
  success: [T.success, T.successL],
  warning: [T.warning, T.warningL],
  danger: [T.danger, T.dangerL],
  accent: [T.accentInk, T.accentL],
};

export const Tag = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border-radius: 4px;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  color: ${(p) => (p.$fg || tagTones[p.$tone || 'neutral'][0])};
  background: ${(p) => (p.$bg || tagTones[p.$tone || 'neutral'][1])};
`;

export const Dot = styled.span`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: ${(p) => p.$color || T.offline};
  box-shadow: 0 0 0 2px ${(p) => (p.$ring ? `${p.$color}33` : 'transparent')};
`;

export function StatusTag({ status, children }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.offline;
  return <Tag $fg={cfg.color} $bg={cfg.bg}><Dot $color={cfg.color} />{children || cfg.label}</Tag>;
}

export function SourceTag({ source, title }) {
  const cfg = SOURCE_COLORS[source] || SOURCE_COLORS.synthetic;
  return <Tag $fg={cfg.fg} $bg={cfg.bg} title={title || cfg.label}><Icon name="layers" size={12} />{cfg.label}</Tag>;
}

export const Stat = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

export const StatLabel = styled.span`
  font-size: 11.5px;
  color: ${T.muted};
  white-space: nowrap;
`;

export const StatValue = styled.span`
  font-family: ${FONT.mono};
  font-variant-numeric: tabular-nums;
  font-size: ${(p) => p.$size || '20px'};
  font-weight: 500;
  color: ${(p) => p.$color || T.text};
  line-height: 1.15;
  white-space: nowrap;
`;

export const StatUnit = styled.span`
  font-size: 12px;
  color: ${T.muted};
  margin-left: 3px;
  font-family: ${FONT.sans};
`;

export const KV = styled.dl`
  display: grid;
  grid-template-columns: ${(p) => p.$cols || 'minmax(110px, auto) 1fr'};
  gap: 5px 12px;
  font-size: 12.5px;
  dt { color: ${T.muted}; }
  dd { color: ${T.text}; min-width: 0; overflow-wrap: break-word; }
`;

const StateBox = styled.div`
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 12px 14px;
  border-radius: 6px;
  border: 1px solid ${(p) => p.$border};
  background: ${(p) => p.$bg};
  color: ${T.text};
  font-size: 12.5px;
  svg { flex-shrink: 0; margin-top: 1px; color: ${(p) => p.$icon}; }
  strong { display: block; font-weight: 600; margin-bottom: 2px; }
`;

export function Callout({ tone = 'info', title, children, icon, role }) {
  const map = {
    info: [T.infoL, 'rgba(43,102,200,.25)', T.info, 'info'],
    warning: [T.warningL, 'rgba(184,110,5,.3)', T.warning, 'alert'],
    danger: [T.dangerL, 'rgba(194,50,58,.3)', T.danger, 'alert'],
    neutral: [T.surfaceAlt, T.border, T.muted, 'info'],
    success: [T.successL, 'rgba(29,138,87,.3)', T.success, 'check'],
  };
  const [bg, border, iconColor, defaultIcon] = map[tone];
  return (
    <StateBox $bg={bg} $border={border} $icon={iconColor} role={role}>
      <Icon name={icon || defaultIcon} />
      <div>{title && <strong>{title}</strong>}{children}</div>
    </StateBox>
  );
}

const Shimmer = styled.div`
  height: ${(p) => p.$h || 12}px;
  width: ${(p) => p.$w || '100%'};
  border-radius: 4px;
  background: linear-gradient(90deg, ${T.surfaceSunk} 0%, ${T.surfaceAlt} 50%, ${T.surfaceSunk} 100%);
  background-size: 200% 100%;
  animation: sk 1.2s linear infinite;
  @keyframes sk { from { background-position: 200% 0; } to { background-position: -200% 0; } }
`;

export function LoadingBlock({ label = 'Loading…', rows = 3 }) {
  return (
    <div role="status" aria-live="polite" style={{ display: 'grid', gap: 8 }}>
      <span style={{ fontSize: 12, color: T.muted }}>{label}</span>
      {Array.from({ length: rows }, (_, i) => <Shimmer key={i} $w={`${90 - i * 18}%`} />)}
    </div>
  );
}

export function EmptyState({ icon = 'info', title, children, action }) {
  return (
    <div style={{ display: 'grid', justifyItems: 'center', textAlign: 'center', gap: 6, padding: '28px 16px', color: T.sub }}>
      <span style={{ color: T.muted }}><Icon name={icon} size={22} /></span>
      {title && <strong style={{ color: T.text, fontWeight: 600 }}>{title}</strong>}
      <div style={{ maxWidth: 440, fontSize: 12.5 }}>{children}</div>
      {action}
    </div>
  );
}

export const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  th {
    position: sticky; top: 0; z-index: 1;
    text-align: left; font-weight: 600; font-size: 11.5px; color: ${T.muted};
    background: ${T.surfaceAlt}; border-bottom: 1px solid ${T.border};
    padding: 7px 10px; white-space: nowrap;
  }
  td { padding: 8px 10px; border-bottom: 1px solid ${T.border}; vertical-align: middle; color: ${T.text}; }
  tbody tr:hover td { background: #F9FAFC; }
  td.num, th.num { text-align: right; font-family: ${FONT.mono}; font-variant-numeric: tabular-nums; white-space: nowrap; }
`;

export const Field = styled.label`
  display: grid;
  gap: 4px;
  font-size: 11.5px;
  color: ${T.sub};
  font-weight: 500;
`;

const inputCss = css`
  height: 30px;
  width: 100%;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid ${T.borderStrong};
  border-radius: 5px;
  background: ${T.surface};
  color: ${T.text};
  font-size: 12.5px;
  &:focus { outline: none; border-color: ${T.accent}; box-shadow: 0 0 0 3px ${T.accentL}; }
`;

export const TextInput = styled.input`${inputCss}`;
export const Select = styled.select`${inputCss}`;
