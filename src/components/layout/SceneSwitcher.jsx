import React from 'react';
import styled from 'styled-components';
import FactoryScene from '../digitalTwin/FactoryScene';

const SceneLayer = styled.div`
  position: absolute;
  inset: 0;
`;

export default function SceneSwitcher({ mId, showNewMachine }) {
  return (
    <SceneLayer>
      <FactoryScene mId={mId} showNewMachine={showNewMachine} />
    </SceneLayer>
  );
}
