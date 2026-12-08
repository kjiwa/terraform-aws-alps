import { adoptStyles, ReactiveElement, unsafeCSS } from 'lit';
import rule from './suite-controls.css?inline';

/** The rule index.css gives the page, for every component's shadow root, under its own styles. */
const controls = unsafeCSS(rule);
const prototype = ReactiveElement.prototype as unknown as { createRenderRoot(): HTMLElement | DocumentFragment };
const createRenderRoot = prototype.createRenderRoot;

prototype.createRenderRoot = function (this: ReactiveElement) {
  const root = createRenderRoot.call(this);
  if (root instanceof ShadowRoot) adoptStyles(root, [controls, ...(this.constructor as typeof ReactiveElement).elementStyles]);
  return root;
};
