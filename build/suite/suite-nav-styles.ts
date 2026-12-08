import { css } from 'lit';

// The kit's sidebar row, mapped onto each of Alps's sidebar lists.
const box = css`
  box-sizing: border-box;
  height: auto;
  min-height: var(--target);
  margin: 0 0 var(--space-1);
  padding: 0 var(--space-2);
  gap: var(--space-2);
  border-radius: var(--radius);
  font-size: var(--text-control);
  box-shadow: none;
`;

const plain = css`
  background: transparent;
  color: var(--text);
  font-weight: 400;
`;

const hover = css`
  background: var(--nav-hover);
`;

const current = css`
  background: var(--nav-current);
  color: var(--nav-current-text);
  font-weight: 600;
`;

/* Inside the row, where a scrolling sidebar cannot clip it. */
const ring = css`
  outline: var(--ring);
  outline-offset: -3px;
`;

/** The mail folders. Added to alps-folder-list. */
export const suiteFolderStyles = css`
  /* A folder's icon is 54px in: the content's and the row's padding, the 30px
     expander and the gap. */
  :host { --strip-slide: 46px; }

  .folder-item { ${box} ${plain} }
  .folder-item .icon { color: var(--muted); }
  @media (hover: hover) {
    .folder-item:hover { ${hover} }
  }
  .folder-item.active { ${current} }
  .folder-item.drop-target { ${hover} }
  /* Upstream's pale wash leaves the count under 4.5:1 on a dark current row. */
  .folder-item.active .folder-badge { background: var(--bg); }

  .sidebar-wrapper.collapsed .folder-item {
    border-start-start-radius: var(--radius);
    border-end-start-radius: var(--radius);
  }

  .folder-icon { margin-inline-end: 0; }

  /* More is a control rather than a folder: it keeps its muted text, and its
     caret takes the expander's width. */
  button.folder-item.more-row { font-size: var(--text-control); }
  .more-caret { padding: 6px; }

  button.folder-item:focus-visible,
  .folder-item:has(> .folder-name:focus-visible) { ${ring} }
  .folder-name:focus-visible { outline: none; }
`;

/** The settings window's sections. Added to alps-category-item. */
export const suiteSectionStyles = css`
  :host { ${box} ${plain} margin-inline: var(--space-2); }
  @media (hover: hover) {
    :host(:hover) { ${hover} }
  }
  :host([active]) { ${current} }
  :host(:focus-visible) { ${ring} }

  .category-icon {
    margin-inline-end: 0;
    color: var(--muted);
    opacity: 1;
  }
`;

/** The contact categories. Added to alps-contacts-categories. */
export const suiteCategoryStyles = css`
  :host { --strip-slide: 8px; }

  .category-item { ${box} ${plain} }
  @media (hover: hover) {
    .category-item:hover { ${hover} }
  }
  .category-item.active { ${current} }
  .category-item.active .category-badge { background: var(--bg); }

  .sidebar-wrapper.collapsed .category-item {
    border-start-start-radius: var(--radius);
    border-end-start-radius: var(--radius);
  }

  .category-icon {
    margin-inline-end: var(--space-2);
    padding: 0;
    color: var(--muted);
  }

  .category-item:has(> .category-control:focus-visible) { ${ring} }
  .category-control:focus-visible { outline: none; }
`;

/** The task lists. Added to tasks-page. */
export const suiteTaskStyles = css`
  :host { --strip-slide: 8px; }

  .sidebar-scroll-content { padding-inline: var(--space-2); }

  .nav-item { ${box} ${plain} }
  .nav-item svg { color: var(--muted); }
  @media (hover: hover) {
    .nav-item:hover { ${hover} }
  }
  .nav-item.active { ${current} }
  .nav-item.active .count { color: var(--nav-current-text); }
  .nav-item:focus-visible { ${ring} }
`;

/** The calendars, a list of checkboxes: the row's box and hover. Added to calendar-page. */
export const suiteCalendarStyles = css`
  :host { --strip-slide: 8px; }

  .sidebar-scroll-content { padding-inline: var(--space-2); }

  .calendar-item { ${box} }
  .calendar-item span { font-size: var(--text-control); }
  @media (hover: hover) {
    .calendar-item:hover { ${hover} }
  }

  .calendar-item:has(> .calendar-control:focus-visible) { ${ring} }
  .calendar-control:focus-visible { outline: none; }
`;
