import { css } from 'lit';

/** Full-screen (whole dashboard) screensaver host: no second backdrop behind the top-layer popover. */
export const fullSaverStyles = css`
  .sv-full-layer::backdrop { display: none; }
`;
