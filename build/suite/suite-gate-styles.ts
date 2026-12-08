import { css } from 'lit';
import { suiteKit } from './suite-kit';

/** The suite bar over a gate card, centered below it. Added to alps-auth-card. */
export const suiteGateStyles = css`
  ${suiteKit}

  :host {
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    overflow: auto;
    background: var(--bg);
  }

  .gate-main {
    flex: 1 0 auto;
    padding-inline: var(--space-3);
  }

  .gate-body {
    color: var(--text);
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-xl);
    line-height: 1.5;
    text-align: start;
  }

  p.subtitle {
    margin: 0 0 var(--space-4);
    font-size: var(--text-md);
    text-align: start;
  }
`;

/** Full-width controls of the kit's size on the sign-in and signed-out cards. */
export const suiteLoginStyles = css`
  .native-input,
  .submit-btn {
    height: var(--target);
    border-radius: var(--radius);
  }

  .submit-btn {
    font-size: var(--text-control);
  }

  .checkbox-group label {
    min-height: var(--target);
    align-items: center;
  }

  .checkbox-group input[type='checkbox'] {
    margin-top: 0;
  }

  .submit-btn:focus-visible,
  .sso-actions a:focus-visible {
    outline: var(--ring);
    outline-offset: var(--ring-offset);
  }

  .sso-actions {
    gap: var(--space-2);
    margin-top: 0;
  }

  .sso-actions a {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-height: var(--target);
    padding: 0 var(--space-4);
    border-radius: var(--radius);
    font-size: var(--text-control);
  }

  .sso-actions .sso-primary:hover {
    border-color: color-mix(in srgb, var(--accent-fill, #2563eb) 85%, var(--text));
    background: color-mix(in srgb, var(--accent-fill, #2563eb) 85%, var(--text));
  }

  /* The link's target already pads the card's lower edge. */
  .sso-actions .sso-secondary {
    margin-bottom: calc(-1 * var(--space-2));
    align-self: flex-start;
    padding: 0;
    border: 0;
    font-size: var(--text-sm);
    text-decoration: underline;
  }
`;
