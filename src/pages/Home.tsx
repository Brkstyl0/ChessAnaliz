import { useState } from 'react';
import { getRecentUsers } from '../lib/chesscom';
import { navigate } from '../App';

export function HomePage() {
  const [name, setName] = useState('');
  const recent = getRecentUsers();
  const go = (u: string) => u.trim() && navigate(`/u/${encodeURIComponent(u.trim().toLowerCase())}`);

  return (
    <div className="home">
      <h1>Oyunlarını anla.</h1>
      <p className="muted">Chess.com kullanıcı adını gir; oyunlarını Stockfish ile analiz edip hamlelerini açıklayalım.</p>
      <form
        className="home-search"
        onSubmit={(e) => {
          e.preventDefault();
          go(name);
        }}
      >
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Chess.com kullanıcı adı"
          aria-label="Chess.com kullanıcı adı"
        />
        <button type="submit" className="primary">
          Oyunları getir
        </button>
      </form>
      {recent.length > 0 && (
        <div className="chips">
          {recent.map((u) => (
            <button key={u} className="chip" onClick={() => go(u)}>
              {u}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
