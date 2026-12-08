import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import './alps-popup';
import { popupStyles } from './alps-popup';
import { logoStyles, renderLogo } from '../utils/branding';
import { suiteKit } from './suite-kit';
import { SUITE } from './suite-config';

/**
 * The suite's side of a bar: the mark and wordmark linking home, then a menu button
 * naming this app that lists the suite. `home-only` is for a gate page, which has the
 * home link alone.
 */
@customElement('alps-suite-bar')
export class AlpsSuiteBar extends LitElement {
  @property({ type: Boolean, attribute: 'home-only' }) homeOnly = false;

  static styles = [logoStyles, popupStyles, suiteKit, css`
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      color: var(--text);
      line-height: 1.5;
    }

    .suite-home:focus-visible,
    .suite-switch:focus-visible {
      outline: var(--ring);
      outline-offset: var(--ring-offset);
    }

    .suite-mark svg,
    .suite-mark img.logo {
      display: block;
      width: 100%;
      height: 100%;
      fill: currentColor;
    }

    /* Beside a header's tabs and search the wordmark is capped; a gate page's is not. */
    :host(:not([home-only])) .suite-name {
      max-width: 12rem;
    }

    /* When the header is short of room the wordmark gives way first, then the switcher's
       label, both by ellipsis. */
    .suite-home {
      flex-shrink: 1000;
    }

    nav {
      display: flex;
      min-width: 0;
    }

    alps-popup {
      display: block;
      min-width: 0;
    }

    /* On a phone the search box needs the room. Hidden from sight only: the link keeps its name. */
    @media (max-width: 29.999rem) {
      :host(:not([home-only])) .suite-name {
        position: absolute;
        width: 1px;
        height: 1px;
        clip-path: inset(50%);
      }
    }

    /* Narrower still there is no room for both: the switcher's menu leads home. */
    @media (max-width: 23.999rem) {
      :host(:not([home-only])) .suite-home {
        display: none;
      }
    }
  `];

  render() {
    return html`
      <a class="suite-home" href=${SUITE.url}><span class="suite-mark">${renderLogo()}</span><span class="suite-name">${SUITE.name}</span></a>
      ${this.homeOnly ? nothing : html`
        <nav aria-label="Switch app">
          <alps-popup align="start">
            <button slot="trigger" type="button" class="suite-switch" aria-label="${SUITE.label}, switch app"><span class="menu-text">${SUITE.label}</span></button>
            ${SUITE.links.map(link => html`
              <a class="dropdown-item" href=${link.url} aria-current=${link.current ? 'page' : nothing}>${link.name}</a>
            `)}
          </alps-popup>
        </nav>
      `}
    `;
  }
}
