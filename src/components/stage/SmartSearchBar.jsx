import React, { useState, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { FONT, T } from '../../styles/theme';
import { Icon } from '../ui/icons';

const MACHINES = [
  { value: 'overall',         label: 'Overall Factory',      line: null,     lineId: 'overall'         },
  { value: 'line1-husker',    label: 'Paddy Husker 01',      line: 'Line 1', lineId: 'line1-husker'    },
  { value: 'line1-milling',   label: 'Rice Milling Unit 01', line: 'Line 1', lineId: 'line1-milling'   },
  { value: 'line1-conveyor',  label: 'Conveyor Belt 01',     line: 'Line 1', lineId: 'line1-conveyor'  },
  { value: 'line1-palletize', label: 'Palletizing Robot 01', line: 'Line 1', lineId: 'line1-palletize' },
  { value: 'line2-husker',    label: 'Paddy Husker 02',      line: 'Line 2', lineId: 'line2-husker'    },
  { value: 'line2-milling',   label: 'Rice Milling Unit 02', line: 'Line 2', lineId: 'line2-milling'   },
  { value: 'line2-conveyor',  label: 'Conveyor Belt 02',     line: 'Line 2', lineId: 'line2-conveyor'  },
  { value: 'line2-palletize', label: 'Palletizing Robot 02', line: 'Line 2', lineId: 'line2-palletize' },
  { value: 'line3-husker',    label: 'Paddy Husker 03',      line: 'Line 3', lineId: 'line3-husker'    },
  { value: 'line3-milling',   label: 'Rice Milling Unit 03', line: 'Line 3', lineId: 'line3-milling'   },
  { value: 'line3-conveyor',  label: 'Conveyor Belt 03',     line: 'Line 3', lineId: 'line3-conveyor'  },
  { value: 'line3-palletize', label: 'Palletizing Robot 03', line: 'Line 3', lineId: 'line3-palletize' },
];

const SearchContainer = styled.div`
  position: relative;
  flex: 1;
  min-width: 0;
`;

const InputWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  background: ${T.surface};
  border: 1px solid ${T.borderStrong};
  border-radius: 5px;
  padding: 0 10px;
  height: 30px;
  color: ${T.muted};
  &:focus-within { border-color: ${T.accent}; box-shadow: 0 0 0 3px ${T.accentL}; }
`;

const Input = styled.input`
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  font: 12.5px ${FONT.sans};
  color: ${T.text};
  &::placeholder { color: ${T.muted}; }
`;

const Dropdown = styled.div`
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 6px;
  box-shadow: 0 6px 16px rgba(19,32,51,.10);
  overflow: hidden;
  z-index: 50;
`;

const DropdownInner = styled.div`
  max-height: 300px;
  overflow-y: auto;
  padding: 4px 0;
`;

const GroupLabel = styled.div`
  padding: 6px 12px 2px;
  font-size: 11.5px;
  font-weight: 600;
  color: ${T.muted};
`;

const Divider = styled.div`
  height: 1px;
  background: ${T.border};
  margin: 4px 0;
`;

const Item = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 12.5px;
  font-weight: ${(p) => (p.$active ? 600 : 400)};
  color: ${(p) => (p.$active ? T.accentInk : T.text)};
  background: ${(p) => (p.$active ? T.accentL : 'transparent')};
  cursor: pointer;
  &:hover { background: ${(p) => (p.$active ? T.accentL : T.surfaceAlt)}; }
`;

const Check = styled.span`
  display: inline-flex;
  color: ${T.accent};
  flex-shrink: 0;
`;

const Empty = styled.div`
  padding: 12px;
  font-size: 12.5px;
  color: ${T.muted};
  text-align: center;
`;

export default function SmartSearchBar({ mId, currentTab, navigate }) {
  const [query, setQuery] = useState('');
  const [open, setOpen]   = useState(false);
  const ref = useRef(null);

  const filtered    = MACHINES.filter((m) => m.label.toLowerCase().includes(query.toLowerCase()));
  const topItems    = filtered.filter((m) => !m.line);
  const line1Items  = filtered.filter((m) => m.line === 'Line 1');
  const line2Items  = filtered.filter((m) => m.line === 'Line 2');
  const line3Items  = filtered.filter((m) => m.line === 'Line 3');

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSelect = (machine) => {
    setQuery('');
    setOpen(false);
    navigate(`/${machine.lineId}/${currentTab}`);
  };

  const isActive = (m) => mId === m.lineId || (mId === 'overall' && !m.line);

  const renderGroup = (label, items, divider) => {
    if (!items.length) return null;
    return (
      <>
        {divider && <Divider />}
        <GroupLabel>{label}</GroupLabel>
        {items.map((m) => (
          <Item key={m.value} $active={isActive(m)} onClick={() => handleSelect(m)}>
            {m.label}
            {isActive(m) && <Check><Icon name="check" size={13} /></Check>}
          </Item>
        ))}
      </>
    );
  };

  return (
    <SearchContainer ref={ref}>
      <InputWrapper>
        <Icon name="search" size={14} />
        <Input
          placeholder="Search machines…" aria-label="Search machines"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onClick={() => setOpen(true)}
        />
      </InputWrapper>

      {open && (
        <Dropdown>
          <DropdownInner>
            {filtered.length === 0 ? (
              <Empty>No machines found</Empty>
            ) : (
              <>
                {topItems.map((m) => (
                  <Item key={m.value} $active={mId === 'overall'} onClick={() => handleSelect(m)}>
                    {m.label}
                    {mId === 'overall' && <Check><Icon name="check" size={13} /></Check>}
                  </Item>
                ))}
                {renderGroup('Line 1', line1Items, topItems.length > 0)}
                {renderGroup('Line 2', line2Items, line1Items.length > 0 || topItems.length > 0)}
                {renderGroup('Line 3', line3Items, line2Items.length > 0 || line1Items.length > 0 || topItems.length > 0)}
              </>
            )}
          </DropdownInner>
        </Dropdown>
      )}
    </SearchContainer>
  );
}
