/**
 * Turns a list of features into the pieces the editor and the read-only view
 * are assembled from. A feature is a plain object; every field is optional
 * except `name`. See features/README.md for the full contract.
 */

const BLOCK_DEFAULTS = {
  hint: '',
  icon: '',
  glyph: '',
  keywords: [],
  markdown: '',
  shortcut: '',
  group: 'Basic blocks',
  order: 1000,
  turnInto: false,
  matches: null,
};

/** The markdown side only: what MarkdownView needs. Never touches Tiptap. */
export function composeDialect(features) {
  return {
    markdownIt: features.map(feature => feature.markdownIt).filter(Boolean),
    markdownItEditor: features.map(feature => feature.markdownItEditor).filter(Boolean),
    markdownItView: features.map(feature => feature.markdownItView).filter(Boolean),
    mounts: features.map(feature => feature.mount).filter(Boolean),
  };
}

export function composeFeatures(features) {
  const composed = {
    names: features.map(feature => feature.name),
    dialect: composeDialect(features),
    tokens: {},
    handlers: {},
    nodes: {},
    marks: {},
    gaps: [],
    alternating: [],
    placeholders: [],
    extensions: [],
    ui: [],
    blocks: [],
  };

  features.forEach((feature) => {
    Object.assign(composed.tokens, feature.tokens);
    Object.assign(composed.handlers, feature.handlers);
    Object.assign(composed.nodes, feature.nodes);
    Object.assign(composed.marks, feature.marks);
    if (feature.gap) composed.gaps.push(feature.gap);
    if (feature.placeholder) composed.placeholders.push(feature.placeholder);
    composed.alternating.push(...(feature.alternating || []));
    if (feature.extensions) composed.extensions.push(feature.extensions);
    composed.ui.push(...(feature.ui || []));
    composed.blocks.push(...(feature.blocks || []).map(block => ({
      ...BLOCK_DEFAULTS,
      ...block,
      feature: feature.name,
    })));
  });

  composed.blocks.sort((a, b) => a.order - b.order);
  return composed;
}
