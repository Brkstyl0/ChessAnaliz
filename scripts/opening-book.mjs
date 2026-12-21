import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';

// Build the position index once in Vite, never on the player's device.
export function openingBook() {
  const positions = new Map();
  for (const letter of 'abcde') {
    const file = new URL('../data/openings/' + letter + '.tsv', import.meta.url);
    const rows = readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(1);
    for (const row of rows) {
      const [eco, name, pgn] = row.split('\t');
      const pos = Chess.default();
      const moves = pgn.split(/\s+/).filter(s => !/^\d+\.$/.test(s));
      for (const [i, san] of moves.entries()) {
        const move = parseSan(pos, san);
        if (!move) throw new Error('Invalid opening: ' + row);
        pos.play(move);
        const key = makeFen(pos.toSetup(), { epd: true });
        const entry = positions.get(key) ?? [0, ''];
        entry[0] = Math.max(entry[0], i + 1);
        if (i + 1 === moves.length) entry[1] = eco + ' · ' + name;
        positions.set(key, entry);
      }
    }
  }
  return positions;
}

export function openingPlugin() {
  const id = 'virtual:opening-book';
  return {
    name: 'chessanaliz-openings',
    resolveId(source) {
      if (source === id) return '\0' + id;
    },
    load(source) {
      if (source !== '\0' + id) return;
      for (const letter of 'abcde') {
        this.addWatchFile(fileURLToPath(new URL('../data/openings/' + letter + '.tsv', import.meta.url)));
      }
      return 'export default new Map(' + JSON.stringify([...openingBook()]) + ')';
    },
  };
}
