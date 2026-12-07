import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import './alps-popup';
import { popupStyles } from './alps-popup';
import { logoStyles, renderLogo } from '../utils/branding';
import { SUITE } from './suite-config';

/**
 * The suite's side of a bar: the mark and wordmark linking home, then the app
 * switcher, as links or folded into one menu. `crowded` is for the mailbox
 * header, which holds tabs and search beside it and so folds sooner.
 */
@customElement('alps-suite-bar')
export class AlpsSuiteBar extends LitElement {
  @property({ type: Boolean, reflect: true }) crowded = false;

  static styles = [logoStyles, popupStyles, css`
    :host {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-width: 0;
      color: var(--text-primary, #111827);
      font-size: 1rem;
      line-height: 1.5;
    }

    a,
    button {
      box-sizing: border-box;
      color: var(--text-primary, #111827);
      text-decoration: none;
    }

    a:focus-visible,
    button:focus-visible {
      outline: 3px solid var(--focus, var(--accent-color, #2563eb));
      outline-offset: 2px;
    }

    .suite-home {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-width: 2.75rem;
      min-height: 2.75rem;
      font-family: var(--font-heading, sans-serif);
      font-weight: 700;
    }

    .suite-home svg,
    .suite-home img.logo {
      flex: none;
      width: 1.75rem;
      height: 1.75rem;
      fill: currentColor;
    }

    .suite-name {
      max-width: 12rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .suite-links {
      display: flex;
      gap: 1rem;
      margin: 0 0 0 1rem;
      padding: 0;
      list-style: none;
    }

    .suite-links li {
      display: flex;
    }

    .navlink {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 2.75rem;
      min-height: 2.75rem;
      padding: 0 0.25rem;
      border-bottom: 3px solid transparent;
      white-space: nowrap;
    }

    .navlink[aria-current] {
      border-bottom-color: var(--accent-color, #2563eb);
      font-weight: 700;
    }

    /* Forced colors paint a transparent border, which would underline every link. */
    @media (forced-colors: active) {
      .navlink {
        border-bottom-color: Canvas;
      }

      .navlink[aria-current] {
        border-bottom-color: Highlight;
      }
    }

    .suite-menu {
      display: none;
    }

    .suite-trigger {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 2.75rem;
      min-height: 2.75rem;
      padding: 0 0.75rem;
      border: 1px solid var(--border-color, #e5e7eb);
      border-radius: 0.5rem;
      background: var(--bg-secondary, #f9fafb);
      font: inherit;
      cursor: pointer;
    }

    .suite-trigger::after {
      content: '';
      flex: none;
      margin: 0.3em 0 0 0.5rem;
      border: 0.3em solid transparent;
      border-top-color: currentColor;
    }

    a.dropdown-item {
      min-width: 13rem;
      min-height: 2.75rem;
      font-size: 1rem;
    }

    a.dropdown-item:hover {
      background: var(--bg-tertiary, #f3f4f6);
    }

    a.dropdown-item:focus-visible {
      outline-offset: -3px;
    }

    a.dropdown-item[aria-current] {
      box-shadow: inset 3px 0 0 var(--accent-color, #2563eb);
      font-weight: 700;
    }

    @media (width < 40rem) {
      .suite-links {
        display: none;
      }

      .suite-menu {
        display: inline-block;
      }
    }

    @media (width < 80rem) {
      :host([crowded]) .suite-links {
        display: none;
      }

      :host([crowded]) .suite-menu {
        display: inline-block;
      }
    }

    /* Hidden from sight only: the link keeps its name. */
    @media (width < 64rem) {
      :host([crowded]) .suite-name {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
    }

    @media (width < 24rem) {
      .suite-name {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }

      /* The search box needs the room; the button keeps its name. */
      :host([crowded]) .suite-label {
        display: none;
      }

      :host([crowded]) .suite-trigger::after {
        margin-inline-start: 0;
      }
    }
  `];

  render() {
    return html`
      <a class="suite-home" href=${SUITE.url}>${renderLogo()}<span class="suite-name">${SUITE.name}</span></a>
      <nav aria-label="Switch app">
        <ul class="suite-links" role="list">
          ${SUITE.links.map(link => html`
            <li><a class="navlink" href=${link.url} aria-current=${link.current ? 'true' : nothing}>${link.name}</a></li>
          `)}
        </ul>
        <alps-popup class="suite-menu" align="start">
          <button slot="trigger" type="button" class="suite-trigger" aria-label="${SUITE.label}, switch app">
            <span class="suite-label">${SUITE.label}</span>
          </button>
          ${SUITE.links.map(link => html`
            <a class="dropdown-item" href=${link.url} aria-current=${link.current ? 'true' : nothing}>${link.name}</a>
          `)}
        </alps-popup>
      </nav>
    `;
  }
}
