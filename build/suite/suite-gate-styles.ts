import { css } from 'lit';

/** The suite bar over a gate card, centered below it. Added to alps-auth-card. */
export const suiteGateStyles = css`
  :host {
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    overflow: auto;
    background: var(--bg-primary, #ffffff);
  }

  .suite-header {
    position: relative;
    display: flex;
    flex: none;
    align-items: center;
    box-sizing: border-box;
    height: calc(3.5rem + 1px);
    padding: 0 1rem;
    border-bottom: 1px solid var(--border-color, #e5e7eb);
    background: var(--bg-secondary, #f9fafb);
  }

  .gate-main {
    display: flex;
    flex: 1 0 auto;
    padding: 1.5rem 1rem;
  }

  .card {
    box-sizing: border-box;
    width: min(100%, 26rem);
    max-width: none;
    margin: auto;
    padding: 1.5rem;
    border: 1px solid var(--border-color, #e5e7eb);
    border-radius: 0.5rem;
    background: var(--bg-secondary, #f9fafb);
    box-shadow: none;
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0 0 0.5rem;
    font-size: 1.5rem;
    line-height: 1.5;
    text-align: start;
  }

  p.subtitle {
    margin: 0 0 1.5rem;
    font-size: 1rem;
    text-align: start;
  }
`;

/** Full-width controls of the suite's size on the sign-in and signed-out cards. */
export const suiteLoginStyles = css`
  .native-input,
  .submit-btn {
    height: 2.75rem;
    border-radius: 0.5rem;
  }

  .submit-btn {
    font-size: 1rem;
  }

  .checkbox-group label {
    min-height: 2.75rem;
    align-items: center;
  }

  .checkbox-group input[type='checkbox'] {
    margin-top: 0;
  }

  .submit-btn:focus-visible,
  .sso-actions a:focus-visible {
    outline: 3px solid var(--focus, var(--accent-color, #2563eb));
    outline-offset: 2px;
  }

  .sso-actions {
    gap: 0.5rem;
    margin-top: 0;
  }

  .sso-actions a {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-height: 2.75rem;
    padding: 0 1.5rem;
    border-radius: 0.5rem;
    font-size: 1rem;
  }

  .sso-actions .sso-primary:hover {
    border-color: color-mix(in srgb, var(--accent-fill, #2563eb) 85%, var(--text-primary, #111827));
    background: color-mix(in srgb, var(--accent-fill, #2563eb) 85%, var(--text-primary, #111827));
  }

  /* The link's 44px target already pads the card's lower edge. */
  .sso-actions .sso-secondary {
    margin-bottom: -0.5rem;
    align-self: flex-start;
    padding: 0;
    border: 0;
    font-size: 0.875rem;
    text-decoration: underline;
  }
`;
