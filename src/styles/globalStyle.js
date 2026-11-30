import { createGlobalStyle } from 'styled-components';
import { FONT, T } from './theme';

const GlobalStyle = createGlobalStyle`
  @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap');

  *, *::before, *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html { font-size: 16px; }

  body {
    font-family: ${FONT.sans};
    font-size: 13px;
    line-height: 1.45;
    background: ${T.bg};
    color: ${T.text};
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }

  button, input, select, textarea { font-family: inherit; font-size: inherit; color: inherit; }

  :focus-visible {
    outline: 2px solid ${T.accentM};
    outline-offset: 1px;
    border-radius: 3px;
  }

  ::selection { background: ${T.accentL}; }

  * { scrollbar-width: thin; scrollbar-color: ${T.borderStrong} transparent; }
  *::-webkit-scrollbar { width: 10px; height: 10px; }
  *::-webkit-scrollbar-track { background: transparent; }
  *::-webkit-scrollbar-thumb { background: ${T.borderStrong}; border-radius: 6px; border: 2px solid ${T.bg}; }

  .num { font-family: ${FONT.mono}; font-variant-numeric: tabular-nums; }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }
  }
`;

export default GlobalStyle;
