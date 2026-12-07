import { css } from 'lit';

/** The mailbox header as the suite bar. Added to alps-header. */
export const suiteHeaderStyles = css`
  :host {
    height: calc(3.5rem + 1px);
    background: var(--bg-secondary, #f9fafb);
  }

  /* The tabs give way, by scrolling, before the search box does. */
  .left-section {
    flex-shrink: 1;
    min-width: 0;
  }

  .center-section {
    min-width: 8rem;
  }

  @media (width < 80rem) {
    .center-section {
      margin: 0 0.75rem;
    }
  }

  :host([ismobile]) .header-container {
    padding: 0 0.5rem;
  }

  :host([ismobile]) .left-section {
    flex-shrink: 0;
    gap: 0.5rem;
  }

  :host([ismobile]) .center-section {
    min-width: 0;
  }
`;

/** The mailbox tabs beside the suite's side of the bar. Added to app-header. */
export const suiteTabStyles = css`
  alps-suite-bar:not(:last-child) {
    padding-inline-end: 0.75rem;
    border-inline-end: 1px solid var(--border-color, #e5e7eb);
  }

  .header-left-slot {
    min-width: 0;
  }

  nav {
    min-width: 0;
    overflow: auto hidden;
    scrollbar-width: thin;
  }

  .nav-tab {
    white-space: nowrap;
  }

  alps-input {
    --alps-input-bg: var(--bg-primary, #ffffff);
  }
`;
