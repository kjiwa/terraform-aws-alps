import { css } from 'lit';
import { suiteKit } from './suite-kit';

/** A menu's rows. Added to popupStyles, which every menu draws its rows with. */
export const suiteItemStyles = css`
  .dropdown-item,
  .dropdown-item:first-of-type,
  .dropdown-item:last-of-type {
    box-sizing: border-box;
    min-height: var(--target);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius);
    font-family: inherit;
    font-size: var(--text-control);
    text-decoration: none;
  }

  /* A long label wraps inside the panel's width; it is not cut. */
  .dropdown-item .item-text {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .dropdown-item[aria-current] {
    border-radius: 0;
    box-shadow: inset 3px 0 0 var(--accent);
    font-weight: 700;
  }
`;

/** A menu's panel, without the arrow. Added to alps-popup. */
export const suitePanelStyles = css`
  .popup-content {
    box-sizing: border-box;
    min-width: var(--menu-width);
    max-width: var(--popup-max-width, 320px);
    padding: var(--space-1);
    border-color: var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: none;
  }

  .popup-content::before,
  .popup-content::after {
    display: none;
  }
`;

/** Buttons at the kit's height and text size. Added to alps-button. */
export const suiteButtonStyles = css`
  button {
    min-height: var(--control);
    font-size: var(--btn-font-size, var(--text-control));
  }
`;

/**
 * The account button as the kit's initials button, with the name and address in the
 * panel instead of the bar. Added to user-profile-menu.
 */
export const suiteUserMenuStyles = css`
  ${suiteKit}

  .user-profile {
    position: relative;
    padding: 0;
  }

  /* Only the storage badge stays, at the button's corner. */
  .user-info {
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    z-index: 1;
    pointer-events: none;
  }

  .menu-identity {
    box-sizing: border-box;
    width: 0;
    min-width: 100%;
    text-align: start;
  }

  .user-info alps-avatar,
  .user-text-container {
    display: none;
  }

  .suite-avatar:focus-visible {
    outline: var(--ring);
    outline-offset: var(--ring-offset);
  }

  alps-popup {
    --popup-max-width: var(--menu-width);
  }
`;
