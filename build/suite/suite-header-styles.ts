import { css } from 'lit';

/** The mailbox header as the suite bar. Added to alps-header. */
export const suiteHeaderStyles = css`
  :host {
    height: calc(var(--bar) + 1px);
    background: var(--surface);
  }

  .header-container {
    gap: var(--space-2);
    padding: 0 var(--space-3);
  }

  /* The tabs give way, by scrolling, before the search box does. */
  .left-section {
    flex-shrink: 1;
    gap: var(--space-2);
    min-width: 0;
  }

  .center-section,
  :host([ismobile]) .center-section {
    min-width: 6rem;
    margin: 0;
  }

  .right-section {
    gap: var(--space-2);
  }
`;

/** The mailbox tabs beside the suite's side of the bar. Added to app-header. */
export const suiteTabStyles = css`
  .header-left-slot {
    gap: var(--space-2);
    min-width: 0;
  }

  nav {
    min-width: 0;
    overflow: auto hidden;
    scrollbar-width: thin;
  }

  .nav-tabs {
    gap: var(--space-3);
  }

  .nav-tab {
    box-sizing: border-box;
    padding: 0 var(--space-1);
    border-bottom-width: 3px;
    color: var(--text);
    font-size: var(--text-md);
    font-weight: 400;
    white-space: nowrap;
  }

  .nav-tab:focus-visible {
    outline: var(--ring);
    outline-offset: -3px;
  }

  .nav-tab[aria-current='page'] {
    border-bottom-color: var(--accent);
    color: var(--text);
    font-weight: 700;
  }

  @media (forced-colors: active) {
    .nav-tab[aria-current='page'] {
      border-bottom-color: Highlight;
    }
  }

  alps-input {
    --alps-input-bg: var(--bg);
  }
`;
