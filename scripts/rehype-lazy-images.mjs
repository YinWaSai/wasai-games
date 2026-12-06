/** Add browser-friendly defaults to Markdown images without changing page chrome. */
export default function rehypeLazyImages() {
  return function transform(tree) {
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;

      if (node.type === 'element' && node.tagName === 'img') {
        node.properties ||= {};
        node.properties.loading ??= 'lazy';
        node.properties.decoding ??= 'async';
      }

      for (const child of node.children || []) visit(child);
    };

    visit(tree);
  };
}
