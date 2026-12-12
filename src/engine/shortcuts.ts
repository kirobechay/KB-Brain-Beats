export type ShortcutAction = 'toggle-play' | 'prev' | 'next' | 'mute' | 'zen';

const EDITABLE = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function shortcutFor(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  targetTag?: string;
}): ShortcutAction | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.targetTag && EDITABLE.has(event.targetTag)) return null;
  switch (event.key) {
    case ' ':
    case 'Spacebar':
      return 'toggle-play';
    case 'ArrowLeft':
      return 'prev';
    case 'ArrowRight':
      return 'next';
    case 'm':
    case 'M':
      return 'mute';
    case 'f':
    case 'F':
      return 'zen';
    default:
      return null;
  }
}
