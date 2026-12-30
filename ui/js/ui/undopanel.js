// Undo history dialog: shows the whole tree (branches included) and lets the
// engineer jump to any state.

import { el, openDialog, toast } from '../controls.js';

export function showHistoryDialog(store) {
  const build = () => {
    const tree = store.undoTree;
    const nodes = tree.nodes;
    const depth = [];
    for (const node of nodes) {
      depth[node.id] = node.parent < 0 ? 0 : (depth[node.parent] ?? 0) + 1;
    }
    const children = new Map();
    for (const node of nodes) {
      if (!children.has(node.parent)) children.set(node.parent, []);
      children.get(node.parent).push(node.id);
    }

    const list = el('div', { class: 'undo-tree' });
    let branchIndex = 0;
    const visit = (id, prefix) => {
      const node = nodes[id];
      const isCurrent = id === tree.currentId;
      const onPath = (() => {
        let cursor = tree.currentId;
        while (cursor >= 0) {
          if (cursor === id) return true;
          cursor = nodes[cursor].parent;
        }
        return false;
      })();
      const row = el('button', {
        class: `undo-node${isCurrent ? ' current' : ''}`,
        style: { paddingLeft: `${8 + depth[id] * 16}px` },
        title: isCurrent ? 'Current state' : 'Jump to this state',
      },
      el('span', { style: { opacity: onPath ? 1 : 0.72 } }, `${prefix}${node.label}`),
      el('span', { style: { flex: '1' } }),
      el('span', { class: 'branch-tag' }, isCurrent ? 'now' : (node.children.length > 1 ? 'branch' : node.children.length === 0 ? 'leaf' : '')));
      row.addEventListener('click', () => {
        store.jumpTo(id);
        dlg.close();
        toast(isCurrent ? 'At this state' : `History → ${node.label}`);
      });
      list.append(row);
      for (const child of children.get(id) || []) visit(child, '');
    };
    visit(0, '');
    return list;
  };

  const body = el('div', {},
    el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
      'Every edit is a node. Undo moves up the tree; editing after an undo creates a new branch and the old branch stays here.'),
    build(),
  );
  const dlg = openDialog({
    title: `Undo history · ${store.undoTree.nodes.length} states`,
    body,
    footer: [
      el('button', { class: 'btn', onclick: () => { store.undo(); dlg.close(); } }, 'Undo'),
      el('button', { class: 'btn', onclick: () => { store.redo(); dlg.close(); } }, 'Redo'),
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close'),
    ],
    width: 'min(460px, 100%)',
  });
  return dlg;
}
